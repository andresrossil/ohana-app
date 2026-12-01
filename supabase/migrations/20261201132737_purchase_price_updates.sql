alter table public.price_history
  add column price_origin text not null default 'quotation'
    check (price_origin in ('manual','quotation','receipt')),
  add column base_unit_price numeric,
  add column purchase_receipt_id uuid,
  add foreign key (company_id,purchase_receipt_id) references public.purchase_receipts(company_id,id),
  add unique (company_id,purchase_receipt_id);
alter table public.purchase_receipts
  add column paid_amount numeric,
  add column price_recorded_by uuid references auth.users(id);

create function public.update_purchase_price(p_company uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  material uuid := (p_data->>'material')::uuid;
  supplier uuid := (p_data->>'supplier')::uuid;
  unit uuid := (p_data->>'unit')::uuid;
  pack uuid := nullif(p_data->>'presentation','')::uuid;
  label text := btrim(p_data->>'name');
  pack_quantity numeric(20,8) := (p_data->>'quantity')::numeric;
  price numeric(18,4) := (p_data->>'price')::numeric;
  currency_code text := p_data->>'currency';
  origin text := p_data->>'origin';
  factor numeric;
  previous numeric;
begin
  if auth.uid() is null or not coalesce(public.company_permission(p_company,'write','catalog'),false) then
    raise exception 'Actualización de precios no autorizada' using errcode='42501';
  end if;
  if not coalesce(price>=0 and price<'Infinity'::numeric and pack_quantity>0 and pack_quantity<'Infinity'::numeric
      and currency_code ~ '^[A-Z]{3}$' and origin in ('manual','quotation'),false) then
    raise exception 'Indica cantidad, precio, moneda y origen válidos';
  end if;
  select u.base_factor/nullif(b.base_factor,0) into factor
    from public.raw_materials m join public.units b on b.company_id=m.company_id and b.id=m.unit_id
    join public.units u on u.company_id=m.company_id and u.id=unit and u.dimension=b.dimension and u.active
    where m.company_id=p_company and m.id=material and m.active for update of m;
  if not found or not coalesce(factor>0,false) or not exists(select 1 from public.business_partners s
      where s.company_id=p_company and s.id=supplier and s.active and s.is_supplier) then
    raise exception 'Selecciona material, proveedor y unidad compatibles de esta empresa';
  end if;
  if pack is null then
    if not coalesce(length(label) between 1 and 160,false) then raise exception 'Indica el nombre de la presentación'; end if;
    select p.id into pack from public.presentations p where p.company_id=p_company and p.raw_material_id=material
      and p.supplier_id=supplier and p.unit_id=unit and p.quantity=pack_quantity and lower(p.name)=lower(label) and p.active
      order by p.created_at,p.id limit 1;
    if pack is null then
      insert into public.presentations(company_id,raw_material_id,supplier_id,unit_id,name,quantity)
        values(p_company,material,supplier,unit,label,pack_quantity) returning id into pack;
    end if;
  elsif not exists(select 1 from public.presentations p where p.company_id=p_company and p.id=pack
    and p.raw_material_id=material and p.supplier_id=supplier and p.unit_id=unit and p.quantity=pack_quantity and p.active) then
    raise exception 'La presentación ya no coincide con el material, proveedor y unidad seleccionados';
  end if;
  perform 1 from public.presentations where company_id=p_company and id=pack for update;
  select h.amount into previous from public.price_history h where h.company_id=p_company
    and h.presentation_id=pack and h.currency=currency_code and (h.effective_on<=current_date or h.effective_on is null)
    order by h.effective_on desc nulls last,h.created_at desc,h.id desc limit 1;
  if previous is distinct from price then
    insert into public.price_history(company_id,presentation_id,amount,currency,effective_on,price_origin,base_unit_price)
      values(p_company,pack,price,currency_code,current_date,origin,price/(pack_quantity*factor));
  end if;
  return pack;
end $$;
revoke all on function public.update_purchase_price(uuid,jsonb) from public,anon;
grant execute on function public.update_purchase_price(uuid,jsonb) to authenticated;

create function access_private.capture_received_price()
returns trigger language plpgsql set search_path='' as $$
declare
  purchase_line jsonb;
  pack_size numeric;
  pack_price numeric;
  unit_symbol text;
  target_pack uuid;
begin
  if old.document_id is not null or new.document_id is null then return new; end if;
  select d.draft->'lines'->(new.document_line-1) into strict purchase_line
    from access_private.purchase_receipt_documents d where d.company_id=new.company_id and d.id=new.document_id;
  new.paid_amount := round(new.quantity*(purchase_line->>'unit_price')::numeric
    -coalesce(nullif(purchase_line->>'discount','')::numeric,0),2);
  new.price_recorded_by := auth.uid();
  if new.supplier_id is not null and not coalesce((purchase_line->>'exceptional_price')::boolean,false) then
    target_pack := new.presentation_id;
    if target_pack is null then
      perform 1 from public.raw_materials where company_id=new.company_id and id=new.material_id for update;
      select symbol into strict unit_symbol from public.units where company_id=new.company_id and id=new.unit_id;
      select p.id into target_pack from public.presentations p where p.company_id=new.company_id and p.raw_material_id=new.material_id
        and p.supplier_id=new.supplier_id and p.unit_id=new.unit_id and p.quantity=1 and p.active
        order by p.created_at,p.id limit 1;
      if target_pack is null then
        insert into public.presentations(company_id,raw_material_id,supplier_id,unit_id,name,quantity)
          values(new.company_id,new.material_id,new.supplier_id,new.unit_id,'Unidad de compra · '||unit_symbol,1)
          returning id into target_pack;
      end if;
      new.presentation_id := target_pack;
    end if;
    select p.quantity*u.base_factor/b.base_factor into pack_size
    from public.presentations p
    join public.units u on u.company_id=p.company_id and u.id=p.unit_id
    join public.raw_materials m on m.company_id=p.company_id and m.id=p.raw_material_id
    join public.units b on b.company_id=m.company_id and b.id=m.unit_id
    where p.company_id=new.company_id and p.id=new.presentation_id and p.raw_material_id=new.material_id
      and p.supplier_id=new.supplier_id and b.dimension=u.dimension and p.active for update of p;
    if pack_size>0 then
      pack_price:=round(new.paid_amount/new.base_quantity*pack_size,4);
      insert into public.price_history(company_id,presentation_id,amount,currency,effective_on,
        price_origin,base_unit_price,purchase_receipt_id)
      values(new.company_id,new.presentation_id,pack_price,new.currency,current_date,
        'receipt',new.paid_amount/new.base_quantity,new.id);
    end if;
  end if;
  return new;
end $$;
create trigger capture_received_price before update of document_id on public.purchase_receipts
for each row execute function access_private.capture_received_price();

create function public.purchase_price_history(p_company uuid,p_material uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not (coalesce(public.company_permission(p_company,'read','inventory'),false)
     or coalesce(public.company_permission(p_company,'read','catalog'),false)) then
    raise exception 'Consulta de precios no autorizada' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by date desc nulls last, recorded_at desc,id desc)
    from (
      select h.id,p.supplier_id,p.id presentation_id,p.name presentation,s.name supplier,u.symbol unit,
        h.amount,h.currency,coalesce(h.base_unit_price,h.amount/nullif(p.quantity*u.base_factor/b.base_factor,0)) unit_price,
        h.effective_on date,h.created_at recorded_at,h.created_by actor,h.price_origin origin,null::text reference,false cancelled
      from public.price_history h
      join public.presentations p on p.company_id=h.company_id and p.id=h.presentation_id
      join public.business_partners s on s.company_id=p.company_id and s.id=p.supplier_id
      join public.units u on u.company_id=p.company_id and u.id=p.unit_id
      join public.raw_materials m on m.company_id=p.company_id and m.id=p.raw_material_id
      join public.units b on b.company_id=m.company_id and b.id=m.unit_id
      where h.company_id=p_company and p.raw_material_id=p_material and h.purchase_receipt_id is null
      union all
      select r.id,r.supplier_id,r.presentation_id,p.name,s.name,u.symbol,
        coalesce(coalesce(r.paid_amount,r.amount)/nullif(r.base_quantity,0)*p.quantity*pu.base_factor/b.base_factor,
          coalesce(r.paid_amount,r.amount)/nullif(r.quantity,0)),r.currency,
        coalesce(r.paid_amount,r.amount)/nullif(r.base_quantity,0),r.received_on,r.created_at,r.price_recorded_by,
        'receipt',coalesce(nullif(r.reference,''),d.purchase_number::text),r.cancelled_at is not null
      from public.purchase_receipts r
      left join access_private.purchase_receipt_documents d on d.company_id=r.company_id and d.id=r.document_id
      left join public.presentations p on p.company_id=r.company_id and p.id=r.presentation_id
      left join public.business_partners s on s.company_id=r.company_id and s.id=r.supplier_id
      join public.units u on u.company_id=r.company_id and u.id=r.unit_id
      left join public.units pu on pu.company_id=p.company_id and pu.id=p.unit_id
      join public.raw_materials m on m.company_id=r.company_id and m.id=r.material_id
      join public.units b on b.company_id=m.company_id and b.id=m.unit_id
      where r.company_id=p_company and r.material_id=p_material
    ) x),'[]'::jsonb);
end $$;
revoke all on function public.purchase_price_history(uuid,uuid) from public,anon;
grant execute on function public.purchase_price_history(uuid,uuid) to authenticated;

-- Read-only projection for planning; receptions and quotations retain their existing sources.
create or replace function public.supply_planning(p_company uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.company_permission(p_company,'read','inventory'),false) then
  raise exception 'Planificación no autorizada' using errcode='42501';
 end if;
 return jsonb_build_object('currency',(select currency from public.companies where id=p_company),'articles',coalesce((
  with articles as (
   select m.id,'material' kind,m.name,m.sku,m.classification,o.name origin,
    u.id unit_id,u.symbol unit,m.minimum_stock minimum,m.maximum_stock maximum,
    coalesce(public.catalog_key(o.name),'') not in ('fabricado','fabricado por mi','fabricado por mí') auto_purchase
   from public.raw_materials m
   join public.units u on u.company_id=m.company_id and u.id=m.unit_id
   left join public.catalog_origins o on o.company_id=m.company_id and o.id=m.origin_id
   where m.company_id=p_company and m.active
   union all
   select v.id,'variant',p.name||' · '||access_private.variant_label(to_jsonb(v)),v.sku,'Producto',o.name,
    null::uuid,'ud',case when (select count(*) from public.product_variants x
      where x.company_id=p.company_id and x.product_id=p.id and x.active)=1 then p.minimum_stock end,null::numeric,true
   from public.products p
   join public.product_variants v on v.company_id=p.company_id and v.product_id=p.id and v.active
   join public.catalog_origins o on o.company_id=p.company_id and o.id=p.origin_id
   where p.company_id=p_company and p.active and public.catalog_key(o.name) in ('comprado','comprado por mi','comprado por mí')
  )
  select jsonb_agg(to_jsonb(a)||jsonb_build_object(
   'physical',coalesce(b.on_hand,0),'reserved',coalesce(b.reserved,0),
   'available',coalesce(b.on_hand-b.reserved-b.blocked,0),
    'draft_count',(select count(*) from access_private.purchase_receipt_documents d
     where d.company_id=p_company and d.state='draft' and d.draft->'lines' @> jsonb_build_array(jsonb_build_object('material',a.id))),
   'last',r.snapshot,'offers',coalesce(q.offers,'[]'::jsonb)) order by a.name,a.id)
  from articles a
  left join public.inventory_balances b on b.company_id=p_company and b.item_kind=a.kind and b.item_id=a.id
  left join lateral (
   select jsonb_build_object('supplier',s.name,'supplier_id',r.supplier_id,'presentation',p.name,
    'presentation_id',r.presentation_id,'date',r.received_on,'quantity',r.quantity,'unit',u.symbol,
    'amount',coalesce(r.paid_amount,r.amount),'currency',r.currency,'unit_cost',coalesce(r.paid_amount,r.amount)/nullif(r.base_quantity,0)) snapshot
   from public.purchase_receipts r
   left join public.business_partners s on s.company_id=r.company_id and s.id=r.supplier_id
   left join public.presentations p on p.company_id=r.company_id and p.id=r.presentation_id
   left join public.units u on u.company_id=r.company_id and u.id=r.unit_id
   where a.kind='material' and r.company_id=p_company and r.material_id=a.id and r.cancelled_at is null
   order by r.received_on desc,r.created_at desc,r.id desc limit 1
  ) r on true
  left join lateral (
   select jsonb_agg(jsonb_build_object('id',p.id,'presentation',p.name,'supplier',s.name,'supplier_id',s.id,
    'quantity',p.quantity,'unit',u.symbol,'unit_id',u.id,'base_quantity',p.quantity*u.base_factor/base.base_factor,
    'amount',h.amount,'currency',h.currency,'date',h.effective_on,'url',p.product_url,
    'unit_cost',h.amount/(p.quantity*u.base_factor/base.base_factor))) offers
   from public.presentations p
   join public.business_partners s on s.company_id=p.company_id and s.id=p.supplier_id and s.active and s.is_supplier
   join public.units u on u.company_id=p.company_id and u.id=p.unit_id and u.active
   join public.units base on base.company_id=p.company_id and base.id=a.unit_id and base.dimension=u.dimension
   left join lateral (
    select h.amount,h.currency,h.effective_on from public.price_history h
    where h.company_id=p.company_id and h.presentation_id=p.id and (h.effective_on<=current_date or h.effective_on is null)
    order by h.effective_on desc nulls last,h.created_at desc,h.id desc limit 1
   ) h on true
   where a.kind='material' and p.company_id=p_company and p.raw_material_id=a.id and p.active and p.quantity>0
  ) q on true
 ),'[]'::jsonb));
end $$;
revoke all on function public.supply_planning(uuid) from public,anon;
grant execute on function public.supply_planning(uuid) to authenticated;

alter table access_private.purchase_order_lines
  add column presentation_id uuid,
  add column unit_price numeric,
  add column discount numeric not null default 0,
  add column currency text,
  add column purchase_document_id uuid,
  add foreign key(company_id,presentation_id) references public.presentations(company_id,id),
  add foreign key(company_id,purchase_document_id) references access_private.purchase_receipt_documents(company_id,id);
create or replace function access_private.purchase_planning(c uuid,action text,data jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  line jsonb; target uuid; material uuid; supplier uuid; unit uuid; expected integer; pack uuid; price numeric; discount_value numeric; currency_code text;
  result_ids jsonb:='[]';
begin
 if auth.uid() is null or not public.company_permission(c,
    case when action='purchase_plan' then 'read' else 'write' end,'inventory') then
  raise exception 'Orden de compra no autorizada' using errcode='42501';
 end if;
 if action='purchase_plan' then
  return coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('material',m.name,'sku',m.sku,
    'supplier',s.name,'unit',u.symbol,'purchase_state',d.state,'purchase_number',d.purchase_number) order by p.purchased,p.created_at,p.id)
    from access_private.purchase_order_lines p
    join public.raw_materials m on m.company_id=p.company_id and m.id=p.material_id
    join public.units u on u.company_id=p.company_id and u.id=p.unit_id
    left join public.business_partners s on s.company_id=p.company_id and s.id=p.supplier_id
    left join access_private.purchase_receipt_documents d on d.company_id=p.company_id and d.id=p.purchase_document_id
    where p.company_id=c),'[]');
 elsif action='purchase_plan_save' then
  if jsonb_typeof(data->'lines') is distinct from 'array' or jsonb_array_length(data->'lines') not between 1 and 100 then
   raise exception 'Agrega entre 1 y 100 materiales';
  end if;
  for line in select value from jsonb_array_elements(data->'lines') loop
   target:=nullif(line->>'id','')::uuid;
   material:=(line->>'material_id')::uuid;
   supplier:=nullif(line->>'supplier_id','')::uuid;
   unit:=(line->>'unit_id')::uuid;
   if not exists(select from public.raw_materials m join public.units base on base.company_id=m.company_id and base.id=m.unit_id
      join public.units u on u.company_id=m.company_id and u.id=unit and u.active and u.dimension=base.dimension
      where m.company_id=c and m.id=material and m.active) then
    raise exception 'Selecciona un material y una unidad compatibles de esta empresa';
   end if;
   if supplier is not null and not exists(select from public.business_partners where company_id=c and id=supplier and is_supplier and active) then
    raise exception 'Selecciona un proveedor activo de esta empresa';
   end if;
   pack:=nullif(line->>'presentation_id','')::uuid;
   price:=nullif(line->>'unit_price','')::numeric;
   discount_value:=coalesce(nullif(line->>'discount','')::numeric,0);
   currency_code:=coalesce(nullif(line->>'currency',''),(select currency from public.companies where id=c));
   if (price is not null and not(price>=0 and price<1e12 and discount_value<=price*(line->>'quantity')::numeric))
      or not(discount_value>=0 and discount_value<1e12 and currency_code~'^[A-Z]{3}$') then
     raise exception 'Precio, descuento o moneda inválidos';
   end if;
   if pack is not null and not exists(select 1 from public.presentations p where p.company_id=c and p.id=pack
       and p.raw_material_id=material and p.supplier_id=supplier and p.active) then
     raise exception 'Presentación no disponible para ese material y proveedor';
   end if;
   if target is null and coalesce((line->>'from_suggestion')::boolean,false) then
    perform pg_advisory_xact_lock(hashtextextended(c::text,0));
    select p.id into target from access_private.purchase_order_lines p
      where p.company_id=c and p.material_id=material and p.supplier_id is not distinct from supplier
      and p.presentation_id is not distinct from pack and p.unit_id=unit and not p.purchased and p.purchase_document_id is null
      order by p.created_at,p.id limit 1;
    if found then continue; end if;
   end if;
   if target is null then
    insert into access_private.purchase_order_lines(company_id,material_id,supplier_id,quantity,unit_id,notes,presentation_id,unit_price,discount,currency)
      values(c,material,supplier,(line->>'quantity')::numeric,unit,coalesce(line->>'notes',''),pack,price,discount_value,currency_code)
      returning id into target;
   else
    update access_private.purchase_order_lines set material_id=material,supplier_id=supplier,
      quantity=(line->>'quantity')::numeric,unit_id=unit,presentation_id=pack,unit_price=price,discount=discount_value,currency=currency_code,notes=coalesce(line->>'notes',''),revision=revision+1
      where company_id=c and id=target and revision=(line->>'revision')::int and purchase_document_id is null;
    if not found then raise exception 'La línea cambió; actualiza la orden antes de editar';end if;
   end if;
   result_ids:=result_ids||jsonb_build_array(target);
  end loop;
  return jsonb_build_object('ids',result_ids);
 elsif action in ('purchase_plan_mark','purchase_plan_delete') then
  target:=(data->>'id')::uuid; expected:=(data->>'revision')::int;
  if action='purchase_plan_delete' then
   delete from access_private.purchase_order_lines where company_id=c and id=target and revision=expected and purchase_document_id is null;
  else
   if jsonb_typeof(data->'purchased') is distinct from 'boolean' then raise exception 'Indica el estado de la línea';end if;
   update access_private.purchase_order_lines set purchased=(data->>'purchased')::boolean,revision=revision+1
     where company_id=c and id=target and revision=expected and purchase_document_id is null;
  end if;
  if not found then raise exception 'La línea cambió; actualiza la orden';end if;
  return jsonb_build_object('id',target);
 end if;
 raise exception 'Acción de orden de compra inválida';
end;
$$;
revoke all on function access_private.purchase_planning(uuid,text,jsonb) from public,anon,authenticated;


create function public.generate_planned_purchases(p_company uuid,p_key uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  cached access_private.operation_requests%rowtype;
  ids uuid[];
  batch record;
  doc jsonb;
  result jsonb := '[]';
  base_currency text;
begin
  if auth.uid() is null or not coalesce(public.company_permission(p_company,'write','inventory'),false) then
    raise exception 'Compras no autorizadas' using errcode='42501';
  end if;
  if p_key is null or jsonb_typeof(p_data->'ids') is distinct from 'array'
      or jsonb_array_length(p_data->'ids') not between 1 and 100 then raise exception 'Selecciona de 1 a 100 líneas'; end if;
  select array_agg(distinct value::uuid) into ids from jsonb_array_elements_text(p_data->'ids');
  perform pg_advisory_xact_lock(hashtextextended(p_company::text,0));
  select * into cached from access_private.operation_requests where company_id=p_company and key=p_key;
  if found then
    if cached.action='generate_planned_purchases' and cached.payload=p_data then return cached.result; end if;
    raise exception 'Identificador utilizado con otros datos';
  end if;
  select currency into strict base_currency from public.companies where id=p_company;
  perform 1 from access_private.purchase_order_lines p where p.company_id=p_company and p.id=any(ids) order by p.id for update;
  if (select count(*) from access_private.purchase_order_lines p
      where p.company_id=p_company and p.id=any(ids) and not p.purchased and p.purchase_document_id is null
        and p.supplier_id is not null and p.unit_price is not null and p.currency=base_currency)<>cardinality(ids) then
    raise exception 'Revisa que las líneas sigan disponibles y tengan proveedor y precio en la moneda de la empresa';
  end if;
  for batch in
    select p.supplier_id,array_agg(p.id) line_ids,jsonb_agg(jsonb_build_object(
      'plan_line',p.id,'material',p.material_id,'presentation',p.presentation_id,'unit',p.unit_id,
      'quantity',p.quantity,'unit_price',p.unit_price,'discount',p.discount) order by p.created_at,p.id) lines
    from access_private.purchase_order_lines p where p.company_id=p_company and p.id=any(ids)
    group by p.supplier_id order by p.supplier_id
  loop
    doc:=access_private.manage_purchase(p_company,'save',gen_random_uuid(),jsonb_build_object('purchase',jsonb_build_object(
      'supplier',batch.supplier_id,'currency',base_currency,'date',current_date,'lines',batch.lines,'expenses','[]'::jsonb)));
    update access_private.purchase_order_lines set purchase_document_id=(doc->>'id')::uuid,revision=revision+1
      where company_id=p_company and id=any(batch.line_ids);
    result:=result||jsonb_build_array(jsonb_build_object('id',doc->'id','number',doc->'purchase_number'));
  end loop;
  insert into access_private.operation_requests(company_id,key,action,payload,result)
    values(p_company,p_key,'generate_planned_purchases',p_data,result);
  return result;
end $$;
revoke all on function public.generate_planned_purchases(uuid,uuid,jsonb) from public,anon;
grant execute on function public.generate_planned_purchases(uuid,uuid,jsonb) to authenticated;

create function access_private.release_unreceived_plan_lines()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.state='cancelled' and old.state='draft' then
    update access_private.purchase_order_lines set purchase_document_id=null,revision=revision+1
      where company_id=new.company_id and purchase_document_id=new.id;
  elsif new.state='draft' and old.draft is distinct from new.draft then
    update access_private.purchase_order_lines p set purchase_document_id=null,revision=revision+1
      where p.company_id=new.company_id and p.purchase_document_id=new.id
      and not exists(select 1 from jsonb_array_elements(new.draft->'lines') e where e->>'plan_line'=p.id::text);
  end if;
  return new;
end $$;
create trigger release_unreceived_plan_lines after update of state,draft on access_private.purchase_receipt_documents
for each row execute function access_private.release_unreceived_plan_lines();
