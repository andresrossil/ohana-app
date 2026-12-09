-- Keep the ledger snapshots and identifiers. Prefer the configured display name.
create or replace view public.fund_balances with (security_invoker=true) as
with ledger as (
  select company_id,fund_key,currency,(array_agg(fund_name order by created_at desc,id))[1] fund_name,
    coalesce(sum(amount) filter(where kind='sale'),0) sales,
    coalesce(sum(amount) filter(where kind='expense'),0) expenses,
    coalesce(sum(amount) filter(where kind='reversal'),0) reversals,
    coalesce(sum(amount) filter(where kind='transfer'),0) transfers,
    sum(amount) balance
  from public.fund_movements where fund_key<>'pending' group by company_id,fund_key,currency
)
select l.company_id,l.fund_key,l.currency,coalesce(p.fund_name,l.fund_name) fund_name,
  l.sales,l.expenses,l.reversals,l.transfers,l.balance
from ledger l left join public.purchase_funds p using(company_id,fund_key,currency)
union all
select p.company_id,p.fund_key,p.currency,p.fund_name,0,0,0,0,0
from public.purchase_funds p
where public.company_permission(p.company_id,'manage') and not exists (
  select 1 from public.fund_movements m where m.company_id=p.company_id and m.fund_key=p.fund_key and m.currency=p.currency
);

do $migration$
declare
  definition text:=pg_get_functiondef('access_private.manage_purchase(uuid,text,uuid,jsonb)'::regprocedure);
  marker text:='    -- Import existing company ledger funds without changing their balances.';
begin
  if strpos(definition,marker)=0 then raise exception 'No se encontró la configuración de fondos'; end if;
  definition:=replace(definition, marker, $sql$
    if data ? 'rename_fund' then
      reason:=regexp_replace(coalesce(data->>'rename_fund',''),'^[[:space:]]+|[[:space:]]+$','','g');
      if length(reason) not between 1 and 100 then raise exception 'Indica el nombre del fondo (1 a 100 caracteres)'; end if;
      if not exists(select 1 from public.fund_balances b where b.company_id=c
        and b.fund_key=data->>'fund_key' and b.currency=data->>'currency') then
        raise exception 'Fondo no disponible';
      end if;
      if exists(select 1 from public.fund_balances b where b.company_id=c
        and (b.fund_key,b.currency)<>(data->>'fund_key',data->>'currency')
        and lower(btrim(b.fund_name))=lower(reason)) then
        raise exception 'Ya existe un fondo con ese nombre';
      end if;
      -- Older ledger-only funds acquire metadata for their existing key.
      insert into public.purchase_funds(company_id,fund_key,currency,fund_name)
        values(c,data->>'fund_key',data->>'currency',reason)
        on conflict(company_id,fund_key,currency) do update set fund_name=excluded.fund_name;
    else
$sql$ || marker);
  marker:=$match$    result:='{}';
  else
    if id_value is not null then$match$;
  if strpos(definition,marker)=0 then raise exception 'No se encontró el cierre de configuración'; end if;
  definition:=replace(definition,marker,'    end if;' || chr(10) || marker);
  marker:='select 1 from public.purchase_funds where company_id=c and currency=current_currency and lower(fund_name)=lower(reason)';
  if strpos(definition,marker)=0 then raise exception 'No se encontró la validación de nombres'; end if;
  execute replace(definition,marker,'select 1 from public.fund_balances where company_id=c and lower(btrim(fund_name))=lower(reason)');
end $migration$;
