-- NULL identifies historical receipts. They never acquire automatic fund movements.
alter table access_private.purchase_receipt_documents
  add column state text check (state in ('draft','received','cancelled')),
  add column revision integer not null default 0,
  add column purchase_number bigint,
  add column draft jsonb,
  add column deficit_authorization jsonb,
  add column cancellation_reason text;
create unique index purchase_number_per_company on access_private.purchase_receipt_documents(company_id,purchase_number)
  where purchase_number is not null;

create table public.purchase_funds (
  company_id uuid not null references public.companies(id),
  id uuid not null default gen_random_uuid(),
  fund_key text not null,
  fund_name text not null,
  currency text not null references public.currencies(code),
  active boolean not null default true,
  primary key (company_id,id),
  unique (company_id,fund_key,currency)
);
alter table public.purchase_funds enable row level security;
revoke all on public.purchase_funds from public,anon,authenticated;
grant select on public.purchase_funds to authenticated;
create policy purchase_funds_read on public.purchase_funds for select to authenticated
  using (public.company_permission(company_id,'read','inventory') or public.company_permission(company_id,'manage'));
-- Expose configured empty funds without inserting financial movements.
create or replace view public.fund_balances with (security_invoker=true) as
select company_id,fund_key,currency,(array_agg(fund_name order by created_at desc,id))[1] fund_name,
  coalesce(sum(amount) filter(where kind='sale'),0) sales,
  coalesce(sum(amount) filter(where kind='expense'),0) expenses,
  coalesce(sum(amount) filter(where kind='reversal'),0) reversals,
  coalesce(sum(amount) filter(where kind='transfer'),0) transfers,
  sum(amount) balance
from public.fund_movements where fund_key<>'pending' group by company_id,fund_key,currency
union all
select p.company_id,p.fund_key,p.currency,p.fund_name,0,0,0,0,0
from public.purchase_funds p
where public.company_permission(p.company_id,'manage') and not exists (
  select 1 from public.fund_movements m where m.company_id=p.company_id and m.fund_key=p.fund_key and m.currency=p.currency
);
alter table public.material_types add column purchase_fund_id uuid,
  add foreign key(company_id,purchase_fund_id) references public.purchase_funds(company_id,id);

alter table public.fund_movements drop constraint fund_movements_kind_check,
  add constraint fund_movements_kind_check check (kind in ('sale','expense','transfer','reversal','pending','capitalization','purchase')),
  add column purchase_document_id uuid,
  add foreign key(company_id,purchase_document_id) references access_private.purchase_receipt_documents(company_id,id);
create unique index purchase_fund_charge_once
  on public.fund_movements(company_id,purchase_document_id,fund_key,currency) where kind='purchase';

create function access_private.purchase_fund_projection(c uuid, payload jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  base_currency text; rate numeric; payment_currency text;
  line jsonb; m record; f public.purchase_funds%rowtype;
  amount numeric; price numeric; quantity numeric; discount numeric; issue text;
  entries jsonb := '[]'; issues jsonb := '[]'; fund_rows jsonb; total numeric := 0;
  acquisition numeric := 0; net_materials numeric := 0;
begin
  select currency into strict base_currency from public.companies where id=c;
  payment_currency:=coalesce(nullif(payload->>'currency',''),base_currency);
  rate:=case when payment_currency=base_currency then 1 else (payload->>'exchange_rate')::numeric end;
  if rate is null or not(rate>0 and rate<1e12) then raise exception 'Indica un tipo de cambio válido'; end if;
  if jsonb_typeof(payload->'lines') is distinct from 'array' or jsonb_typeof(coalesce(payload->'expenses','[]')) is distinct from 'array' then
    raise exception 'Detalle de compra inválido';
  end if;
  if jsonb_array_length(payload->'lines') not between 1 and 100 or jsonb_array_length(coalesce(payload->'expenses','[]'))>100 then
    raise exception 'Agrega entre 1 y 100 materiales y un máximo de 100 gastos';
  end if;
  for line in select value from jsonb_array_elements(payload->'lines') loop
    select r.id,r.name,r.sku,r.classification,t.id type_id,t.name type_name,t.purchase_fund_id,p.fund_key,p.active fund_active,p.currency
    into m from public.raw_materials r
    left join public.material_types t on t.company_id=r.company_id and t.key=r.classification
    left join public.purchase_funds p on p.company_id=t.company_id and p.id=t.purchase_fund_id
    where r.company_id=c and r.id=(line->>'material')::uuid and r.active;
    if not found then raise exception 'Material no disponible en esta empresa'; end if;
    quantity:=(line->>'quantity')::numeric;
    price:=(line->>'unit_price')::numeric;
    discount:=coalesce(nullif(line->>'discount','')::numeric,0);
    amount:=round(quantity*price-discount,2);
    if not coalesce(quantity>0 and quantity<1e12 and price>=0 and price<1e12 and discount>=0 and amount>=0 and amount<1e15,false) then
      raise exception 'Cantidad, precio o descuento inválidos para %',m.name;
    end if;
    net_materials:=net_materials+amount;
    total:=total+amount;
    issue:=case when m.type_id is null then 'Material sin clasificación'
      when m.purchase_fund_id is null then 'Tipo de material sin fondo asociado'
      when not coalesce(m.fund_active,false) then 'Fondo asociado inactivo'
      when m.currency<>base_currency then 'El fondo debe usar la moneda de valoración de la empresa' end;
    if issue is not null then
      issues:=issues||jsonb_build_array(jsonb_build_object('material',m.id,'name',m.name,'sku',m.sku,'type',m.type_name,'reason',issue,'amount',round(amount*rate,2)));
    end if;
    entries:=entries||jsonb_build_array(line||jsonb_build_object('kind','material','type_id',m.type_id,'type_name',m.type_name,'fund',case when issue is null then m.purchase_fund_id end,'net',amount));
  end loop;
  for line in select value from jsonb_array_elements(coalesce(payload->'expenses','[]')) loop
    amount:=round((line->>'amount')::numeric,2);
    if not coalesce(amount>0 and amount<1e15,false) or length(btrim(coalesce(line->>'concept',''))) not between 1 and 200 then
      raise exception 'Indica el concepto y un importe positivo para cada gasto';
    end if;
    select * into f from public.purchase_funds where company_id=c and id=nullif(line->>'fund','')::uuid and currency=base_currency and active;
    if not found then
      issues:=issues||jsonb_build_array(jsonb_build_object('name',line->>'concept','reason','Gasto sin fondo válido y activo','amount',round(amount*rate,2)));
    end if;
    if coalesce((line->>'acquisition')::boolean,false) then acquisition:=acquisition+amount; end if;
    total:=total+amount;
    entries:=entries||jsonb_build_array(line||jsonb_build_object('kind','expense','fund',f.id,'net',amount));
  end loop;
  if acquisition>0 and net_materials=0 then raise exception 'Los gastos incorporados al costo requieren materiales con importe neto positivo'; end if;
  select coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('projected',x.balance-x.amount,'deficit',greatest(0,x.amount-x.balance)) order by x.id),'[]') into fund_rows
  from (
    select p.id,p.fund_key,p.fund_name,p.currency,coalesce(b.balance,0) balance,round(sum((e->>'net')::numeric)*rate,2) amount
    from jsonb_array_elements(entries) e
    join public.purchase_funds p on p.company_id=c and p.id=(e->>'fund')::uuid
    left join public.fund_balances b on b.company_id=c and b.fund_key=p.fund_key and b.currency=p.currency
    group by p.id,p.fund_key,p.fund_name,p.currency,b.balance
  ) x;
  return jsonb_build_object('entries',entries,'issues',issues,'funds',fund_rows,'total',total,
    'currency',payment_currency,'valuation_currency',base_currency,'rate',rate,'net_materials',net_materials,'acquisition',acquisition);
end $$;
revoke all on function access_private.purchase_fund_projection(uuid,jsonb) from public,anon,authenticated;

create function access_private.manage_purchase(c uuid, action text, k uuid, data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  doc access_private.purchase_receipt_documents%rowtype;
  cached access_private.operation_requests%rowtype;
  id_value uuid := nullif(data->>'id','')::uuid;
  hdr jsonb; quote jsonb; result jsonb; row_data jsonb; deficits jsonb;
  rate numeric; seq integer:=0; running numeric:=0; allocation numeric:=0; previous numeric;
  supplier uuid; supplier_name text; receipt uuid; movement public.fund_movements%rowtype;
  reason text; current_currency text;
begin
  if auth.uid() is null or not public.company_permission(c,case when action in ('list','preview','configuration') then 'read' else 'write' end,'inventory') then
    raise exception 'Compras no autorizadas' using errcode='42501';
  end if;
  if action='list' then
    return coalesce((select jsonb_agg(to_jsonb(d)||jsonb_build_object('supplier_name',p.name) order by d.purchase_number desc)
      from access_private.purchase_receipt_documents d left join public.business_partners p on p.company_id=c and p.id=d.supplier_id
      where d.company_id=c and d.state is not null),'[]');
  elsif action='configuration' then
    return coalesce((select jsonb_agg(to_jsonb(p) order by fund_name) from public.purchase_funds p where company_id=c),'[]');
  elsif action='preview' then
    return access_private.purchase_fund_projection(c,data);
  end if;
  if k is null or length(data::text)>150000 then raise exception 'Operación incompleta'; end if;
  perform pg_advisory_xact_lock(hashtextextended(c::text,0));
  select * into cached from access_private.operation_requests where company_id=c and key=k;
  if found then
    if cached.action='purchase_funds_'||action and cached.payload=data then return cached.result; end if;
    raise exception 'Identificador utilizado con otros datos';
  end if;

  if action='configure' then
    if not public.company_permission(c,'manage') then raise exception 'Configuración no autorizada' using errcode='42501'; end if;
    select currency into strict current_currency from public.companies where id=c;
    -- Import existing company ledger funds without changing their balances.
    insert into public.purchase_funds(company_id,fund_key,fund_name,currency)
      select c,b.fund_key,b.fund_name,b.currency from public.fund_balances b where b.company_id=c and b.currency=current_currency
      on conflict do nothing;
    if data ? 'create_fund' then
      reason:=btrim(data->>'create_fund');
      if length(coalesce(reason,'')) not between 1 and 100 then raise exception 'Indica el nombre del fondo (1 a 100 caracteres)'; end if;
      if exists(select 1 from public.purchase_funds where company_id=c and currency=current_currency and lower(fund_name)=lower(reason)) then
        raise exception 'Ya existe un fondo con ese nombre';
      end if;
      insert into public.purchase_funds(company_id,fund_key,fund_name,currency)
        values(c,'purchase:'||gen_random_uuid()::text,reason,current_currency);
    elsif data ? 'active' then
      update public.purchase_funds set active=(data->>'active')::boolean where company_id=c and id=(data->>'fund')::uuid;
      if not found then raise exception 'Fondo no disponible'; end if;
    elsif data ? 'material' then
      if not public.company_permission(c,'write','catalog') then raise exception 'Edición de materiales no autorizada' using errcode='42501'; end if;
      update public.raw_materials set classification=(select key from public.material_types where company_id=c and id=(data->>'type')::uuid)
        where company_id=c and id=(data->>'material')::uuid;
      if not found then raise exception 'Material no disponible'; end if;
    elsif data ? 'type' then
      if not exists(select 1 from public.purchase_funds where company_id=c and active and id=(data->>'fund')::uuid) then
        raise exception 'Selecciona un fondo activo de esta empresa';
      end if;
      update public.material_types set purchase_fund_id=(data->>'fund')::uuid,revision=revision+1
        where company_id=c and id=(data->>'type')::uuid;
      if not found then raise exception 'Tipo no disponible'; end if;
    end if;
    result:='{}';
  else
    if id_value is not null then
      select * into strict doc from access_private.purchase_receipt_documents
        where company_id=c and id=id_value and state is not null for update;
      if doc.revision is distinct from (data->>'revision')::integer then raise exception 'La compra cambió. Vuelve a abrirla'; end if;
    end if;
    if action='save' then
      if id_value is not null and doc.state<>'draft' then raise exception 'Solo se pueden editar borradores'; end if;
      hdr:=data->'purchase';
      quote:=access_private.purchase_fund_projection(c,hdr);
      supplier:=nullif(hdr->>'supplier','')::uuid;
      if supplier is not null and not exists(select 1 from public.business_partners where company_id=c and id=supplier and active and is_supplier) then
        raise exception 'Selecciona un proveedor activo de esta empresa'; end if;
      if id_value is null then
        insert into access_private.purchase_receipt_documents(company_id,supplier_id,received_on,reference,currency,exchange_rate,state,purchase_number,draft)
        values(c,supplier,(hdr->>'date')::date,coalesce(hdr->>'reference',''),quote->>'currency',(quote->>'rate')::numeric,'draft',
          (select coalesce(max(purchase_number),0)+1 from access_private.purchase_receipt_documents where company_id=c),hdr)
        returning * into doc;
      else
        update access_private.purchase_receipt_documents set supplier_id=supplier,received_on=(hdr->>'date')::date,
          reference=coalesce(hdr->>'reference',''),currency=quote->>'currency',exchange_rate=(quote->>'rate')::numeric,draft=hdr,revision=revision+1
          where company_id=c and id=id_value returning * into doc;
      end if;
    elsif action='receive' then
      if doc.state is distinct from 'draft' then raise exception 'Solo se puede recibir un borrador'; end if;
      if data ? 'lines' then raise exception 'La recepción utiliza las cantidades guardadas en el borrador'; end if;
      lock table public.fund_movements in share row exclusive mode;
      quote:=access_private.purchase_fund_projection(c,doc.draft);
      if jsonb_array_length(quote->'issues')>0 then return jsonb_build_object('status','invalid','projection',quote); end if;
      select coalesce(jsonb_object_agg(e->>'id',(e->>'deficit')::numeric),'{}') into deficits
        from jsonb_array_elements(quote->'funds') e where (e->>'deficit')::numeric>0;
      if deficits<>'{}' and (not public.company_permission(c,'manage') or
        exists (select 1 from jsonb_each_text(deficits) f where not coalesce((data->'approved'->>f.key)::numeric>=f.value::numeric,false))) then
        return jsonb_build_object('status','insufficient','projection',quote,'deficits',deficits,'can_approve',public.company_permission(c,'manage'));
      end if;
      rate:=(quote->>'rate')::numeric;
      for row_data in select value from jsonb_array_elements(quote->'entries') where value->>'kind'='material' loop
        seq:=seq+1;
        previous:=allocation;
        running:=running+(row_data->>'net')::numeric;
        allocation:=coalesce(round((quote->>'acquisition')::numeric*running/nullif((quote->>'net_materials')::numeric,0),2),0);
        receipt:=(access_private.operations(c,'receive',gen_random_uuid(),jsonb_build_object(
          'material',row_data->>'material','presentation',row_data->>'presentation','unit',row_data->>'unit','quantity',row_data->>'quantity',
          'amount',(row_data->>'net')::numeric+allocation-previous,'currency',doc.currency,'exchange_rate',rate,
          'date',doc.received_on,'supplier',doc.supplier_id,'reference',doc.reference))->>'id')::uuid;
        update public.purchase_receipts set document_id=doc.id,document_line=seq where company_id=c and id=receipt;
      end loop;
      select name into supplier_name from public.business_partners where company_id=c and id=doc.supplier_id;
      for row_data in select value from jsonb_array_elements(quote->'funds') where (value->>'amount')::numeric>0 loop
        insert into public.fund_movements(company_id,fund_key,fund_name,kind,currency,amount,occurred_on,created_by,description,reference,operation_id,detail,purchase_document_id)
        values(c,row_data->>'fund_key',row_data->>'fund_name','purchase',row_data->>'currency',-(row_data->>'amount')::numeric,
          doc.received_on,auth.uid(),'Salida por compra '||doc.purchase_number,doc.reference,k,
          jsonb_build_object('origin','automatic','supplier',supplier_name,'purchase_number',doc.purchase_number,
            'lines',(select jsonb_agg(e) from jsonb_array_elements(quote->'entries') e where e->>'fund'=row_data->>'id')),doc.id);
      end loop;
      update access_private.purchase_receipt_documents set state='received',revision=revision+1,
        deficit_authorization=case when deficits<>'{}' then jsonb_build_object('by',auth.uid(),'at',clock_timestamp(),'deficits',deficits) end
        where company_id=c and id=doc.id returning * into doc;
    elsif action='cancel' then
      reason:=btrim(coalesce(data->>'reason',''));
      if doc.state is null or doc.state='cancelled' or length(reason) not between 5 and 500 then raise exception 'Indica un motivo de anulación válido'; end if;
      update access_private.purchase_receipt_documents set state='cancelled',revision=revision+1,cancellation_reason=reason
        where company_id=c and id=doc.id returning * into doc;
      for receipt in select id from public.purchase_receipts where company_id=c and document_id=doc.id order by document_line loop
        perform access_private.document_cancellation(c,'confirm',gen_random_uuid(),jsonb_build_object('source_kind','purchase','source_id',receipt,'reason',reason));
      end loop;
      for movement in select * from public.fund_movements where company_id=c and purchase_document_id=doc.id and kind='purchase' loop
        insert into public.fund_movements(company_id,fund_key,fund_name,kind,currency,amount,occurred_on,created_by,description,reference,operation_id,reversal_of,detail,purchase_document_id)
          values(c,movement.fund_key,movement.fund_name,'reversal',movement.currency,-movement.amount,
          (now() at time zone 'America/Guatemala')::date,auth.uid(),reason,movement.reference,k,movement.id,
          jsonb_build_object('origin','automatic'),doc.id);
      end loop;
    else raise exception 'Acción inválida'; end if;
    result:=to_jsonb(doc);
  end if;
  insert into access_private.operation_requests(company_id,key,action,payload,result)
    values(c,k,'purchase_funds_'||action,data,result);
  return result;
end $$;
create function public.manage_purchase(p_company uuid,p_action text,p_key uuid default null,p_data jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select access_private.manage_purchase(p_company,p_action,p_key,p_data)
$$;
revoke all on function public.manage_purchase(uuid,text,uuid,jsonb),access_private.manage_purchase(uuid,text,uuid,jsonb) from public,anon;
grant execute on function public.manage_purchase(uuid,text,uuid,jsonb),access_private.manage_purchase(uuid,text,uuid,jsonb) to authenticated;

create function access_private.guard_integrated_purchase_reversal()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.cancelled_at is null and new.cancelled_at is not null and exists (
    select 1 from access_private.purchase_receipt_documents d
    where d.company_id=old.company_id and d.id=old.document_id and d.state in ('draft','received')
  ) then
    raise exception 'Anula la compra completa desde Compras';
  end if;
  return new;
end $$;
revoke all on function access_private.guard_integrated_purchase_reversal() from public,anon,authenticated;
create trigger guard_integrated_purchase_reversal before update of cancelled_at on public.purchase_receipts
  for each row execute function access_private.guard_integrated_purchase_reversal();

create function access_private.purchase_fund_report(c uuid, criteria jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  start_on date := (criteria->>'from')::date;
  end_on date := (criteria->>'to')::date;
  selected_fund text := nullif(criteria->>'fund','');
  draft_row record; projection jsonb; projected_rows jsonb := '[]'; drafts jsonb := '[]';
  invalid_count integer := 0; unassigned numeric := 0; pending_total numeric := 0;
  rows jsonb; periods jsonb; classifications jsonb; alerts jsonb; base_currency text;
begin
  if auth.uid() is null or not public.company_permission(c,'manage') then
    raise exception 'Informe de fondos no autorizado' using errcode='42501';
  end if;
  if start_on is null or end_on is null or not isfinite(start_on) or not isfinite(end_on) or start_on>end_on then
    raise exception 'Selecciona un período válido';
  end if;
  select currency into strict base_currency from public.companies where id=c;
  for draft_row in select d.*,p.name supplier_name from access_private.purchase_receipt_documents d
    left join public.business_partners p on p.company_id=c and p.id=d.supplier_id
    where d.company_id=c and d.state='draft' order by d.received_on,d.purchase_number
  loop
    begin
      projection:=access_private.purchase_fund_projection(c,draft_row.draft);
      projected_rows:=projected_rows||projection->'funds';
      pending_total:=pending_total+round((projection->>'total')::numeric*(projection->>'rate')::numeric,2);
      if jsonb_array_length(projection->'issues')>0 then
        invalid_count:=invalid_count+1;
        unassigned:=unassigned+coalesce((select sum((e->>'amount')::numeric) from jsonb_array_elements(projection->'issues') e),0);
      end if;
      drafts:=drafts||jsonb_build_array(jsonb_build_object('id',draft_row.id,'number',draft_row.purchase_number,'supplier',draft_row.supplier_name,
        'date',draft_row.received_on,'currency',projection->>'currency','amount',projection->'total','funds',projection->'funds','issues',projection->'issues'));
    exception when others then
      invalid_count:=invalid_count+1;
      drafts:=drafts||jsonb_build_array(jsonb_build_object('id',draft_row.id,'number',draft_row.purchase_number,'supplier',draft_row.supplier_name,'date',draft_row.received_on,'unavailable',true));
    end;
  end loop;
  select coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('projected',x.balance-x.amount,'deficit',greatest(0,x.amount-x.balance)) order by x.balance-x.amount,x.fund_name),'[]') into rows from (
    select b.currency||'/'||b.fund_key id,b.fund_name,b.currency,b.balance,
      coalesce((select sum((e->>'amount')::numeric) from jsonb_array_elements(projected_rows) e
        where e->>'fund_key'=b.fund_key and e->>'currency'=b.currency),0) amount
    from public.fund_balances b where b.company_id=c
  ) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by currency),'[]') into periods from (
    select currency,
      coalesce(sum(amount) filter (where occurred_on<start_on),0) opening,
      coalesce(sum(amount) filter (where occurred_on>=start_on and kind='sale'),0) sales,
      coalesce(sum(amount) filter (where occurred_on>=start_on and kind='purchase'),0) purchases,
      coalesce(sum(amount) filter (where occurred_on>=start_on and kind='capitalization'),0) capitalization,
      coalesce(sum(amount) filter (where occurred_on>=start_on and kind='capitalization' and detail->>'capital_origin'='owners'),0) owners,
      coalesce(sum(amount) filter (where occurred_on>=start_on and kind='capitalization' and detail->>'capital_origin'='reinvested'),0) reinvested,
      coalesce(sum(amount) filter (where occurred_on>=start_on and kind='capitalization' and detail->>'capital_origin'='opening'),0) opening_adjustments,
      coalesce(sum(amount) filter (where occurred_on>=start_on and kind='capitalization'
        and coalesce(detail->>'capital_origin','other') not in ('owners','reinvested','opening')),0) other_capital,
      coalesce(sum(amount) filter (where occurred_on>=start_on and kind='expense' and detail->>'total_withdrawal' is distinct from 'true'),0) expenses,
      coalesce(sum(amount) filter (where occurred_on>=start_on and kind='expense' and detail->>'total_withdrawal'='true'),0) withdrawals,
      coalesce(sum(amount) filter (where occurred_on>=start_on and kind='transfer' and amount>0),0) incoming,
      coalesce(sum(amount) filter (where occurred_on>=start_on and kind='transfer' and amount<0),0) outgoing,
      coalesce(sum(amount) filter (where occurred_on>=start_on and kind='reversal'),0) reversals,
      coalesce(sum(amount),0) closing
    from public.fund_movements where company_id=c and fund_key<>'pending' and occurred_on<=end_on
      and (selected_fund is null or currency||'/'||fund_key=selected_fund)
    group by currency
  ) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by amount desc),'[]') into classifications from (
    select coalesce(e->>'type_name','Gastos adicionales') classification,sum((e->>'net')::numeric*d.exchange_rate) amount,
      jsonb_agg(distinct jsonb_build_object('id',d.id,'number',d.purchase_number)) documents
    from public.fund_movements m join access_private.purchase_receipt_documents d on d.company_id=m.company_id and d.id=m.purchase_document_id
    cross join lateral jsonb_array_elements(m.detail->'lines') e
    where m.company_id=c and m.kind='purchase' and m.occurred_on between start_on and end_on and d.state='received'
      and (selected_fund is null or m.currency||'/'||m.fund_key=selected_fund)
    group by 1
  ) x;
  select jsonb_build_object(
    'unclassified',count(*) filter(where t.id is null),
    'missing_fund',count(*) filter(where t.id is not null and t.purchase_fund_id is null),
    'inactive_fund',count(*) filter(where f.id is not null and not f.active)
  ) into alerts
  from public.raw_materials m left join public.material_types t on m.company_id=t.company_id and m.classification=t.key
    left join public.purchase_funds f on f.company_id=t.company_id and f.id=t.purchase_fund_id
  where m.company_id=c and m.active;
  return jsonb_build_object('funds',rows,'drafts',drafts,'pending_total',pending_total,'invalid_count',invalid_count,'unassigned',unassigned,
    'periods',periods,'classifications',classifications,'alerts',alerts,'currency',base_currency);
end $$;
create function public.purchase_fund_report(p_company uuid,p_criteria jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select access_private.purchase_fund_report(p_company,p_criteria)
$$;
revoke all on function public.purchase_fund_report(uuid,jsonb),access_private.purchase_fund_report(uuid,jsonb) from public,anon;
grant execute on function public.purchase_fund_report(uuid,jsonb),access_private.purchase_fund_report(uuid,jsonb) to authenticated;

do $$
declare original text:=pg_get_functiondef('access_private.purchase_documents(uuid)'::regprocedure);
begin
  if strpos(original,'where r.company_id=c')=0 then raise exception 'No se encontró la consulta histórica de compras'; end if;
  execute replace(original,'where r.company_id=c','where r.company_id=c and not exists (
    select 1 from access_private.purchase_receipt_documents managed
    where managed.company_id=c and managed.id=r.document_id and managed.state is not null
  )');
end $$;

do $$
declare definition text:=pg_get_functiondef('access_private.capitalize_funds(uuid,uuid,jsonb)'::regprocedure);
begin
  if strpos(definition,'occurred_on,created_by,description,operation_id)')=0
     or strpos(definition,'amount_value,movement_date,auth.uid(),note,k);')=0
  then raise exception 'No se encontró la inserción de capitalización'; end if;
  definition:=replace(definition,'occurred_on,created_by,description,operation_id)',
    'occurred_on,created_by,description,operation_id,detail)');
  definition:=replace(definition,'amount_value,movement_date,auth.uid(),note,k);',
    $insert$amount_value,movement_date,auth.uid(),note,k,jsonb_build_object(
      'capital_origin',coalesce(data->>'capital_origin','other'),'notes',coalesce(data->>'notes','')));$insert$);
  definition:=replace(definition,'movement_date :=', $validate$
  if coalesce(data->>'capital_origin','other') not in ('owners','reinvested','opening','other')
    or length(coalesce(data->>'notes',''))>1000 then raise exception 'Revisa el origen y las observaciones'; end if;
  movement_date :=$validate$);
  execute definition;
end $$;

do $$
declare definition text:=pg_get_functiondef('access_private.record_fund_movement(uuid,uuid,jsonb)'::regprocedure);
begin
  if strpos(definition,'select * into origin from public.fund_movements')=0 then raise exception 'No se encontró el flujo de egresos'; end if;
  definition:=replace(definition,'select * into origin from public.fund_movements','select fund_key,fund_name into origin.fund_key,origin.fund_name from public.fund_balances');
  definition:=replace(definition,'select * into destination from public.fund_movements','select fund_key,fund_name into destination.fund_key,destination.fund_name from public.fund_balances');
  definition:=replace(definition,'and kind=''sale'' order by created_at desc,id limit 1','limit 1');
  execute replace(definition,'select fund_key,fund_name into origin from public.fund_movements',$guard$
  if target is null and nullif(data->>'purchase_number','') is not null then
    perform pg_advisory_xact_lock(hashtextextended(c::text,0));
  end if;
  if target is null and nullif(data->>'purchase_number','') is not null and exists (
    select 1 from public.fund_movements m join access_private.purchase_receipt_documents d
      on d.company_id=m.company_id and d.id=m.purchase_document_id
    where m.company_id=c and m.kind='purchase' and m.currency=ccy and m.fund_key=data->>'origin'
      and d.purchase_number=(data->>'purchase_number')::bigint and d.state='received'
  ) then
    raise exception 'Este fondo ya tiene un cargo automático por la compra. Agrega los gastos de la compra en su documento de origen.';
  end if;
  select fund_key,fund_name into origin$guard$);
end $$;
