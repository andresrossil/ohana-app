create function access_private.save_purchase_fund_assignments(c uuid, changes jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  change record;
  base_currency text;
begin
  if auth.uid() is null or not coalesce(public.company_permission(c,'manage'),false)
    or not coalesce(public.company_permission(c,'write','inventory'),false) then
    raise exception 'Configuración no autorizada' using errcode='42501';
  end if;
  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) not between 1 and 1000 then
    raise exception 'Indica las clasificaciones que deseas actualizar';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(c::text,0));
  select currency into strict base_currency from public.companies where id=c;
  for change in select * from jsonb_to_recordset(changes) as x(type_id uuid, fund_id uuid, revision int) order by type_id
  loop
    if change.fund_id is not null and not exists (
      select 1 from public.purchase_funds where company_id=c and id=change.fund_id and active and currency=base_currency
    ) then raise exception 'Selecciona un fondo activo en la moneda de la empresa'; end if;
    update public.material_types set purchase_fund_id=change.fund_id, revision=revision+1
      where company_id=c and id=change.type_id and revision=change.revision;
    if not found then raise exception 'Una clasificación cambió. Vuelve a abrir Asignación de fondos para ver la configuración actual'; end if;
  end loop;
end $$;
create function public.save_purchase_fund_assignments(p_company uuid, p_changes jsonb)
returns void language sql security invoker set search_path='' as $$
  select access_private.save_purchase_fund_assignments(p_company,p_changes)
$$;
revoke all on function access_private.save_purchase_fund_assignments(uuid,jsonb), public.save_purchase_fund_assignments(uuid,jsonb) from public,anon;
grant execute on function access_private.save_purchase_fund_assignments(uuid,jsonb), public.save_purchase_fund_assignments(uuid,jsonb) to authenticated;


create or replace function access_private.purchase_fund_report(c uuid, criteria jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  start_on date := (criteria->>'from')::date;
  end_on date := (criteria->>'to')::date;
  selected_fund text := nullif(criteria->>'fund','');
  draft_row record; projection jsonb; projected_rows jsonb := '[]'; drafts jsonb := '[]';
  invalid_count integer := 0; unassigned numeric := 0; pending_total numeric := 0;
  plan record; known_amount numeric;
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
      projected_rows:=projected_rows||(projection->'funds');
      pending_total:=pending_total+round((projection->>'total')::numeric*(projection->>'rate')::numeric,2);
      if jsonb_array_length(projection->'issues')>0 then
        invalid_count:=invalid_count+1;
        unassigned:=unassigned+coalesce((select sum((e->>'amount')::numeric) from jsonb_array_elements(projection->'issues') e),0);
      end if;
      drafts:=drafts||jsonb_build_array(jsonb_build_object('id',draft_row.id,'number',draft_row.purchase_number,'supplier',draft_row.supplier_name,
        'date',draft_row.received_on,'currency',projection->>'currency','amount',projection->'total','funds',projection->'funds','issues',projection->'issues'));
    exception when others then
      invalid_count:=invalid_count+1;
      -- Saved drafts can become invalid when a material is archived. Retain their known commitment.
      known_amount := null;
      begin
        select round((coalesce((select sum(round((e->>'quantity')::numeric*(e->>'unit_price')::numeric
          -coalesce(nullif(e->>'discount','')::numeric,0),2)) from jsonb_array_elements(draft_row.draft->'lines') e),0)
          + coalesce((select sum(round((e->>'amount')::numeric,2)) from jsonb_array_elements(draft_row.draft->'expenses') e),0))
          * draft_row.exchange_rate,2) into known_amount;
      exception when data_exception then
        known_amount := null;
      end;
      pending_total:=pending_total+coalesce(known_amount,0);
      unassigned:=unassigned+coalesce(known_amount,0);
      drafts:=drafts||jsonb_build_array(jsonb_build_object('id',draft_row.id,'number',draft_row.purchase_number,'supplier',draft_row.supplier_name,'date',draft_row.received_on,'unavailable',true));
    end;
  end loop;
  -- One statement snapshot sees a planning line or its generated draft, never both.
  with pending as (
    select p.supplier_id, case when p.currency=base_currency and p.unit_price is not null
      then round(p.quantity*p.unit_price-coalesce(p.discount,0),2) end amount,
      case when m.active and f.active and f.currency=base_currency then f.fund_key end fund_key
    from access_private.purchase_order_lines p
    join public.raw_materials m on m.company_id=p.company_id and m.id=p.material_id
    left join public.material_types t on t.company_id=m.company_id and t.key=m.classification
    left join public.purchase_funds f on f.company_id=t.company_id and f.id=t.purchase_fund_id
    where p.company_id=c and not p.purchased and p.purchase_document_id is null
  ), per_fund as (
    select fund_key, sum(amount) amount from pending where fund_key is not null and amount is not null group by fund_key
  )
  select (select count(*) from pending) line_count,
    (select count(*) from pending where fund_key is null or amount is null) unresolved,
    (select count(distinct supplier_id) + case when count(*) filter(where supplier_id is null)>0 then 1 else 0 end
      from pending where fund_key is null and amount is not null) unassigned_purchases,
    coalesce((select sum(amount) from pending),0) amount,
    coalesce((select sum(amount) from pending where fund_key is null),0) unassigned,
    coalesce((select jsonb_agg(jsonb_build_object('fund_key',fund_key,'currency',base_currency,'amount',amount)) from per_fund),'[]') funds
  into plan;
  pending_total:=pending_total+plan.amount;
  unassigned:=unassigned+plan.unassigned;
  projected_rows:=projected_rows||plan.funds;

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
    'inactive_fund',count(*) filter(where f.id is not null and (not f.active or f.currency<>base_currency)),
    'types_pending',(select count(*) from public.material_types mt
      left join public.purchase_funds pf on pf.company_id=mt.company_id and pf.id=mt.purchase_fund_id
      where mt.company_id=c and (pf.id is null or not pf.active or pf.currency<>base_currency))
  ) into alerts
  from public.raw_materials m left join public.material_types t on m.company_id=t.company_id and m.classification=t.key
    left join public.purchase_funds f on f.company_id=t.company_id and f.id=t.purchase_fund_id
  where m.company_id=c and m.active;
  return jsonb_build_object('funds',rows,'drafts',drafts,'pending_total',pending_total,'invalid_count',invalid_count,'unassigned',unassigned,
    'planning_count',plan.line_count,'planning_unresolved',plan.unresolved,
    'unassigned_purchases',invalid_count+plan.unassigned_purchases,
    'periods',periods,'classifications',classifications,'alerts',alerts,'currency',base_currency);
end $$;
