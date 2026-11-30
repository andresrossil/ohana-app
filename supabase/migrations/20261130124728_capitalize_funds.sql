alter table public.fund_movements drop constraint fund_movements_kind_check,
  add constraint fund_movements_kind_check check (
    kind in ('sale','expense','transfer','reversal','pending','capitalization')
  );

create function access_private.capitalize_funds(c uuid,k uuid,data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  note text := btrim(coalesce(data->>'description',''));
  lines jsonb := data->'lines';
  entry jsonb;
  prior access_private.operation_requests%rowtype;
  fund public.fund_balances%rowtype;
  amount_value numeric;
  movement_date date;
begin
  if auth.uid() is null or not public.company_permission(c,'manage') then
    raise exception 'Fondos no autorizados' using errcode='42501';
  end if;
  if k is null or length(note) not between 1 and 500 or jsonb_typeof(lines) is distinct from 'array' then
    raise exception 'Revisa la fecha, el concepto y los fondos';
  end if;
  if jsonb_array_length(lines) not between 1 and 100 or length(data::text)>50000 then
    raise exception 'Agrega entre 1 y 100 líneas';
  end if;
  movement_date := (data->>'date')::date;
  if movement_date is null or not isfinite(movement_date) then raise exception 'Indica una fecha válida'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ohana:fund-entry:'||c::text||k::text,0));
  select * into prior from access_private.operation_requests where company_id=c and key=k;
  if found then
    if prior.action='capitalize_funds' and prior.payload=data then return; end if;
    raise exception 'El identificador ya corresponde a otro movimiento';
  end if;
  if (select count(distinct (line->>'fund_key',line->>'currency')) from jsonb_array_elements(lines) line) <> jsonb_array_length(lines) then
    raise exception 'Selecciona un fondo distinto en cada línea';
  end if;
  for entry in select value from jsonb_array_elements(lines) loop
    if coalesce(entry->>'amount','') !~ '^[0-9]{1,20}([.][0-9]{1,2})?$' then
      raise exception 'Ingresa un importe positivo con hasta dos decimales';
    end if;
    amount_value := (entry->>'amount')::numeric;
    if amount_value<=0 then raise exception 'Ingresa un importe mayor que cero'; end if;
    select * into fund from public.fund_balances
      where company_id=c and fund_key=entry->>'fund_key' and currency=entry->>'currency';
    if not found then raise exception 'Selecciona un fondo de la empresa'; end if;
    insert into public.fund_movements
      (company_id,fund_key,fund_name,kind,currency,amount,occurred_on,created_by,description,operation_id)
    values(c,fund.fund_key,fund.fund_name,'capitalization',fund.currency,amount_value,movement_date,auth.uid(),note,k);
  end loop;
  insert into access_private.operation_requests(company_id,key,action,payload,result)
    values(c,k,'capitalize_funds',data,'{}');
end $$;

create function public.capitalize_funds(p_company uuid,p_key uuid,p_data jsonb)
returns void language sql security invoker set search_path='' as $$
  select access_private.capitalize_funds(p_company,p_key,p_data)
$$;
revoke all on function access_private.capitalize_funds(uuid,uuid,jsonb),public.capitalize_funds(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function access_private.capitalize_funds(uuid,uuid,jsonb),public.capitalize_funds(uuid,uuid,jsonb) to authenticated;
