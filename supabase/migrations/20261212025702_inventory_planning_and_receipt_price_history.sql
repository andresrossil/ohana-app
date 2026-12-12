-- Optional planning per material; legacy rows remain included by default.
alter table public.raw_materials
  add column include_in_inventory_planning boolean not null default true;
comment on column public.raw_materials.include_in_inventory_planning is
  'Incluye el material en la planificación automática de inventario y compras sugeridas.';

-- Mark receipt-created price events as voided on cancellation without deleting history.
alter table public.price_history
  add column voided_at timestamptz,
  add column previous_amount numeric(18,4),
  add column price_variation numeric(18,4);
create index price_history_active_latest_idx
  on public.price_history(company_id,presentation_id,currency,effective_on desc,created_at desc,id desc)
  where voided_at is null;

create function access_private.void_cancelled_purchase_price()
returns trigger language plpgsql set search_path='' as $$
begin
  if old.cancelled_at is distinct from new.cancelled_at then
    update public.price_history h set voided_at=new.cancelled_at
    where h.company_id=new.company_id and h.purchase_receipt_id=new.id;
  end if;
  return new;
end $$;
create trigger void_cancelled_purchase_price
after update of cancelled_at on public.purchase_receipts
for each row execute function access_private.void_cancelled_purchase_price();

-- Record one weighted net price per material/supplier/presentation/currency per receipt.
-- All rows in a purchase are represented by the stored draft before receipt starts.
drop trigger if exists capture_received_price on public.purchase_receipts;
create or replace function access_private.capture_received_price()
returns trigger language plpgsql set search_path='' as $$
declare
  purchase_line jsonb;
  document_draft jsonb;
  received_date date;
  pack_size numeric;
  pack_price numeric;
  base_price numeric;
  unit_symbol text;
  target_pack uuid;
  first_line bigint;
  latest_price numeric;
begin
  if old.document_id is not null or new.document_id is null then return new; end if;
  select d.draft,d.received_on into strict document_draft,received_date
  from access_private.purchase_receipt_documents d
  where d.company_id=new.company_id and d.id=new.document_id;
  purchase_line:=document_draft->'lines'->(new.document_line-1);
  new.paid_amount:=round(new.quantity*(purchase_line->>'unit_price')::numeric
    -coalesce(nullif(purchase_line->>'discount','')::numeric,0),2);
  new.price_recorded_by:=auth.uid();
  if new.supplier_id is null or coalesce(nullif(purchase_line->>'update_current_price','')::boolean,
       not coalesce(nullif(purchase_line->>'exceptional_price','')::boolean,false)) is not true then
    return new;
  end if;

  target_pack:=new.presentation_id;
  if target_pack is null then
    perform 1 from public.raw_materials where company_id=new.company_id and id=new.material_id for update;
    select symbol into strict unit_symbol from public.units where company_id=new.company_id and id=new.unit_id;
    select p.id into target_pack from public.presentations p
      where p.company_id=new.company_id and p.raw_material_id=new.material_id
        and p.supplier_id=new.supplier_id and p.unit_id=new.unit_id and p.quantity=1 and p.active
      order by p.created_at,p.id limit 1;
    if target_pack is null then
      insert into public.presentations(company_id,raw_material_id,supplier_id,unit_id,name,quantity)
      values(new.company_id,new.material_id,new.supplier_id,new.unit_id,'Unidad de compra · '||unit_symbol,1)
      returning id into target_pack;
    end if;
    new.presentation_id:=target_pack;
  end if;

  select p.quantity*u.base_factor/b.base_factor into pack_size
  from public.presentations p
  join public.units u on u.company_id=p.company_id and u.id=p.unit_id
  join public.raw_materials m on m.company_id=p.company_id and m.id=p.raw_material_id
  join public.units b on b.company_id=m.company_id and b.id=m.unit_id
  where p.company_id=new.company_id and p.id=target_pack and p.raw_material_id=new.material_id
    and p.supplier_id=new.supplier_id and u.dimension=b.dimension and p.active;
  if pack_size is null or pack_size<=0 then return new; end if;

  with lines as (
    select x.value line,x.ordinality
    from jsonb_array_elements(document_draft->'lines') with ordinality x(value,ordinality)
  ), eligible as (
    select l.ordinality,l.line,u.base_factor/b.base_factor unit_factor,
      (l.line->>'quantity')::numeric qty,
      (l.line->>'unit_price')::numeric price,
      coalesce(nullif(l.line->>'discount','')::numeric,0) discount
    from lines l
    join public.raw_materials m on m.company_id=new.company_id and m.id=nullif(l.line->>'material','')::uuid
    join public.units b on b.company_id=m.company_id and b.id=m.unit_id
    join public.units u on u.company_id=new.company_id and u.id=nullif(l.line->>'unit','')::uuid and u.dimension=b.dimension
    where l.line->>'material'=new.material_id::text
      and coalesce(nullif(l.line->>'update_current_price','')::boolean,
        not coalesce(nullif(l.line->>'exceptional_price','')::boolean,false))
      and case when nullif(l.line->>'presentation','') is null
        then target_pack=new.presentation_id and l.line->>'unit'=purchase_line->>'unit'
        else nullif(l.line->>'presentation','')::uuid=target_pack end
      and (l.line->>'quantity')::numeric>0
  )
  select min(ordinality),sum(qty*price-discount)/nullif(sum(qty*unit_factor),0)
    into first_line,base_price from eligible;

  -- The first eligible line writes the grouped weighted average exactly once.
  if first_line is distinct from new.document_line or base_price is null or base_price<0 then return new; end if;
  pack_price:=round(base_price*pack_size,4);
  select h.amount into latest_price
  from public.price_history h
  where h.company_id=new.company_id and h.presentation_id=target_pack and h.currency=new.currency
    and h.voided_at is null and (h.effective_on<=received_date or h.effective_on is null)
  order by coalesce(h.effective_on,h.created_at::date) desc,h.created_at desc,h.id desc limit 1;
  if latest_price is distinct from pack_price then
    insert into public.price_history(company_id,presentation_id,amount,currency,effective_on,
      price_origin,base_unit_price,purchase_receipt_id,previous_amount,price_variation)
    values(new.company_id,target_pack,pack_price,new.currency,received_date,
      'receipt',base_price,new.id,latest_price,case when latest_price is null then null else pack_price-latest_price end);
  end if;
  return new;
end $$;
create trigger capture_received_price before update of document_id on public.purchase_receipts
for each row execute function access_private.capture_received_price();

-- Ensure every current-price lookup skips voided receipt events.
create or replace function public.update_purchase_price(p_company uuid,p_data jsonb)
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
    and h.presentation_id=pack and h.currency=currency_code and h.voided_at is null
    and (h.effective_on<=current_date or h.effective_on is null)
    order by coalesce(h.effective_on,h.created_at::date) desc,h.created_at desc,h.id desc limit 1;
  if previous is distinct from price then
    insert into public.price_history(company_id,presentation_id,amount,currency,effective_on,price_origin,base_unit_price)
      values(p_company,pack,price,currency_code,current_date,origin,price/(pack_quantity*factor));
  end if;
  return pack;
end $$;
revoke all on function public.update_purchase_price(uuid,jsonb) from public,anon;
grant execute on function public.update_purchase_price(uuid,jsonb) to authenticated;

-- Min/max planner excludes only marked materials; values and manual purchasing stay intact.
do $patch$
declare d text; marker text;
begin
  d:=pg_get_functiondef('access_private.material_minimum_plan(uuid,integer,integer)'::regprocedure);
  marker:='join public.raw_materials m on m.company_id=c and m.id=i.material_id';
  if strpos(d,marker)=0 then raise exception 'No se reconoce el origen de materiales del plan de inventario'; end if;
  d:=replace(d,marker,marker||' and m.include_in_inventory_planning');
  marker:='where m.company_id=c';
  if strpos(d,marker)=0 then raise exception 'No se reconoce el listado de materiales del plan de inventario'; end if;
  d:=replace(d,marker,'where m.company_id=c and m.include_in_inventory_planning');
  execute d;
end $patch$;

create or replace function public.purchase_price_history(p_company uuid,p_material uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not (coalesce(public.company_permission(p_company,'read','inventory'),false)
     or coalesce(public.company_permission(p_company,'read','catalog'),false)) then
    raise exception 'Consulta de precios no autorizada' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by date desc nulls last,recorded_at desc,id desc)
    from (
      select h.id,p.supplier_id,p.id presentation_id,p.name presentation,s.name supplier,u.symbol unit,
        h.amount,h.currency,coalesce(h.base_unit_price,h.amount/nullif(p.quantity*u.base_factor/b.base_factor,0)) unit_price,
        h.effective_on date,h.created_at recorded_at,h.created_by actor,h.price_origin origin,
        coalesce(nullif(d.reference,''),d.purchase_number::text) reference,h.voided_at is not null cancelled,
        h.previous_amount,h.price_variation,d.id purchase_document_id
      from public.price_history h
      join public.presentations p on p.company_id=h.company_id and p.id=h.presentation_id
      left join public.business_partners s on s.company_id=p.company_id and s.id=p.supplier_id
      join public.units u on u.company_id=p.company_id and u.id=p.unit_id
      join public.raw_materials m on m.company_id=p.company_id and m.id=p.raw_material_id
      join public.units b on b.company_id=m.company_id and b.id=m.unit_id
      left join public.purchase_receipts r on r.company_id=h.company_id and r.id=h.purchase_receipt_id
      left join access_private.purchase_receipt_documents d on d.company_id=r.company_id and d.id=r.document_id
      where h.company_id=p_company and p.raw_material_id=p_material
      union all
      select r.id,r.supplier_id,r.presentation_id,p.name,s.name,u.symbol,
        coalesce(coalesce(r.paid_amount,r.amount)/nullif(r.base_quantity,0)*p.quantity*pu.base_factor/b.base_factor,
          coalesce(r.paid_amount,r.amount)/nullif(r.quantity,0)),
        r.currency,coalesce(r.paid_amount,r.amount)/nullif(r.base_quantity,0),r.received_on,r.created_at,r.price_recorded_by,
        'receipt',coalesce(nullif(r.reference,''),d.purchase_number::text),r.cancelled_at is not null,null::numeric,null::numeric,d.id
      from public.purchase_receipts r
      left join access_private.purchase_receipt_documents d on d.company_id=r.company_id and d.id=r.document_id
      left join public.presentations p on p.company_id=r.company_id and p.id=r.presentation_id
      left join public.business_partners s on s.company_id=r.company_id and s.id=r.supplier_id
      join public.units u on u.company_id=r.company_id and u.id=r.unit_id
      left join public.units pu on pu.company_id=p.company_id and pu.id=p.unit_id
      join public.raw_materials m on m.company_id=r.company_id and m.id=r.material_id
      join public.units b on b.company_id=m.company_id and b.id=m.unit_id
      where r.company_id=p_company and r.material_id=p_material
        and not exists(select 1 from public.price_history linked
          where linked.company_id=r.company_id and linked.purchase_receipt_id=r.id)
        and not exists(select 1 from public.purchase_receipts grouped
          join public.price_history event on event.company_id=grouped.company_id and event.purchase_receipt_id=grouped.id
          where grouped.company_id=r.company_id and grouped.document_id is not null
            and grouped.document_id=r.document_id and grouped.material_id=r.material_id
            and grouped.supplier_id is not distinct from r.supplier_id
            and grouped.presentation_id is not distinct from r.presentation_id
            and grouped.currency=r.currency and event.price_origin='receipt')
    ) x),'[]'::jsonb);
end $$;
revoke all on function public.purchase_price_history(uuid,uuid) from public,anon;
grant execute on function public.purchase_price_history(uuid,uuid) to authenticated;

do $patch$
declare d text; marker text;
begin
  d:=pg_get_functiondef('access_private.material_purchase_quote(uuid,uuid)'::regprocedure);
  marker:='join public.price_history h on h.company_id=pp.company_id and h.presentation_id=pp.id';
  if strpos(d,marker)=0 then raise exception 'No se reconoce la lectura del precio vigente para costos'; end if;
  d:=replace(d,marker,marker||' and h.voided_at is null');
  execute d;
end $patch$;

-- Excluded materials are not offered in automatic purchase suggestions.
do $patch$
declare d text; marker text;
begin
  d:=pg_get_functiondef('public.supply_planning(uuid)'::regprocedure);
  marker:='u.id unit_id,u.symbol unit,m.minimum_stock minimum,m.maximum_stock maximum,';
  if strpos(d,marker)=0 then raise exception 'No se reconoce el resumen de materiales de compra'; end if;
  d:=replace(d,marker,marker||'m.include_in_inventory_planning,');
  marker:='then p.minimum_stock end,null::numeric,true';
  if strpos(d,marker)=0 then raise exception 'No se reconoce la línea de productos de compra'; end if;
  d:=replace(d,marker,'then p.minimum_stock end,null::numeric,true,true');
  marker:='where h.company_id=p.company_id and h.presentation_id=p.id and (';
  if strpos(d,marker)=0 then raise exception 'No se reconoce la consulta de precios de compra sugerida'; end if;
  d:=replace(d,marker,'where h.company_id=p.company_id and h.presentation_id=p.id and h.voided_at is null and (');
  execute d;
end $patch$;

-- Excluded materials do not contribute to dashboard reorder counts or rows.
do $patch$
declare d text; marker text;
begin
  d:=pg_get_functiondef('public.company_dashboard(uuid)'::regprocedure);
  marker:='where m.active and m.minimum_stock>0';
  if strpos(d,marker)=0 then raise exception 'No se reconoce el conteo de reorden del Dashboard'; end if;
  d:=replace(d,marker,'where m.active and m.include_in_inventory_planning and m.minimum_stock>0');
  marker:='where m.company_id=p_company and m.active and m.minimum_stock>0';
  if strpos(d,marker)=0 then raise exception 'No se reconoce el listado de reorden del Dashboard'; end if;
  d:=replace(d,marker,'where m.company_id=p_company and m.active and m.include_in_inventory_planning and m.minimum_stock>0');
  execute d;
end $patch$;

-- Preserve catalog sheet workflow while saving the new per-material flag.
do $patch$
declare d text; before_def text;
begin
  d:=pg_get_functiondef('public.save_material_sheet(uuid,uuid,jsonb)'::regprocedure);
  before_def:=d;
  d:=replace(d,$old$'maximumStock'])$old$,$new$'maximumStock','includeInPlanning'])$new$);
  d:=replace(d,$old$   if r ? 'maximumStock' then$old$,$new$
   if r ? 'includeInPlanning' then
    update public.raw_materials set include_in_inventory_planning=(r->>'includeInPlanning')::boolean
    where company_id=p_company and id=mid;
   end if;
   if r ? 'maximumStock' then$new$);
  if d=before_def or strpos(d,'includeInPlanning')=0 then
    raise exception 'No se pudo incorporar la configuración de planificación al guardado del material';
  end if;
  execute d;
end $patch$;

-- Current price/history views exclude cancelled price events but retain their audit rows.
do $patch$
declare d text; before_def text;
begin
  d:=pg_get_viewdef('public.current_prices'::regclass,true); before_def:=d;
  d:=replace(d,'WHERE h_1.company_id = p.company_id AND h_1.presentation_id = p.id AND (',
    'WHERE h_1.company_id = p.company_id AND h_1.presentation_id = p.id AND h_1.voided_at IS NULL AND (');
  if d=before_def then raise exception 'No se pudo actualizar la vista de precios vigentes'; end if;
  execute 'create or replace view public.current_prices with (security_invoker=true) as '||d;

  d:=pg_get_viewdef('public.material_sheet'::regclass,true); before_def:=d;
  d:=replace(d,'WHERE h_1.company_id = p.company_id AND h_1.presentation_id = p.id AND (',
    'WHERE h_1.company_id = p.company_id AND h_1.presentation_id = p.id AND h_1.voided_at IS NULL AND (');
  d:=replace(d,'WHERE ph.company_id = p.company_id AND pp.raw_material_id = p.raw_material_id',
    'WHERE ph.company_id = p.company_id AND ph.voided_at IS NULL AND pp.raw_material_id = p.raw_material_id');
  if d=before_def then raise exception 'No se pudo actualizar la vista del catálogo de precios'; end if;
  execute 'create or replace view public.material_sheet with (security_invoker=true) as '||d;
end $patch$;

notify pgrst,'reload schema';
