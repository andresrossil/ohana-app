alter table public.currencies add column symbol text not null default '';
update public.currencies set symbol=case code
 when 'GTQ' then 'Q' when 'MXN' then '$' when 'USD' then 'US$' when 'EUR' then chr(8364)
 when 'HNL' then 'L' when 'CRC' then chr(8353) when 'COP' then '$' else symbol end;

alter table public.countries add column default_currency_code text references public.currencies(code);
update public.countries set default_currency_code=case code
 when 'GT' then 'GTQ' when 'MX' then 'MXN' when 'US' then 'USD' when 'SV' then 'USD'
 when 'HN' then 'HNL' when 'CR' then 'CRC' when 'PA' then 'USD' when 'CO' then 'COP'
 when 'ES' then 'EUR' else 'USD' end;
alter table public.countries alter column default_currency_code set not null;
alter table public.business_partners
 add column country_code text references public.countries(code),
 add column usual_currency_code text references public.currencies(code);

update public.business_partners b set
 country_code=coalesce(b.country_code,nullif(s.details->>'country',''),case c.currency
  when 'GTQ' then 'GT' when 'MXN' then 'MX' when 'USD' then 'US' when 'HNL' then 'HN'
  when 'CRC' then 'CR' when 'COP' then 'CO' when 'EUR' then 'ES' else null end),
 usual_currency_code=coalesce(b.usual_currency_code,c.currency)
from public.companies c
left join public.company_settings s on s.company_id=c.id
where b.company_id=c.id and (b.is_customer or b.is_supplier) and (b.country_code is null or b.usual_currency_code is null);

create or replace function access_private.platform_admin(action text,data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare target uuid;code_value text;label text;enabled boolean;default_ccy text;symbol_value text;
begin
 if not access_private.platform_access() then raise exception 'Administración de plataforma no autorizada' using errcode='42501';end if;
 if action='list' then
  return jsonb_build_object(
   'users',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'verified',u.email_confirmed_at is not null,'platform_admin',pa.user_id is not null)) from auth.users u left join access_private.platform_admins pa on pa.user_id=u.id),'[]'),
   'countries',coalesce((select jsonb_agg(to_jsonb(c) order by c.name) from public.countries c),'[]'),
   'currencies',coalesce((select jsonb_agg(to_jsonb(c) order by c.name) from public.currencies c),'[]'));
 end if;
 if action='role' then
  target:=(data->>'user')::uuid;
  if target=auth.uid() then raise exception 'No puedes modificar tu propio rol global' using errcode='42501';end if;
  if not exists(select 1 from auth.users where id=target and email_confirmed_at is not null) then raise exception 'Selecciona una cuenta verificada';end if;
  if (data->>'enabled')::boolean then insert into access_private.platform_admins(user_id) values(target) on conflict do nothing;else delete from access_private.platform_admins where user_id=target;end if;
 elsif action in('country','currency') then
  code_value:=upper(trim(data->>'code'));label:=trim(data->>'name');enabled:=coalesce((data->>'active')::boolean,true);
  if code_value is null or label is null or length(label) not between 1 and 100 or (action='country' and code_value!~'^[A-Z]{2}$')or(action='currency' and code_value!~'^[A-Z]{3}$')then raise exception 'Utiliza código ISO y nombre válidos';end if;
  if action='country' then
   default_ccy:=upper(trim(data->>'default_currency_code'));
   if default_ccy is null or not exists(select 1 from public.currencies where code=default_ccy and active) then raise exception 'Selecciona una moneda predeterminada activa';end if;
   if not enabled and exists(select 1 from public.company_settings where details->>'country'=code_value) then raise exception 'Este país está configurado en una empresa y no se puede desactivar';end if;
   insert into public.countries(code,name,active,default_currency_code) values(code_value,label,enabled,default_ccy)
   on conflict(code) do update set name=excluded.name,active=excluded.active,default_currency_code=excluded.default_currency_code;
  else
   symbol_value:=trim(data->>'symbol');
   if symbol_value is null or length(symbol_value) not between 1 and 12 then raise exception 'Indica un símbolo de moneda de hasta 12 caracteres';end if;
   if not enabled and (exists(select 1 from public.companies where currency=code_value) or exists(select 1 from public.countries where active and default_currency_code=code_value)) then raise exception 'Esta moneda es base de una empresa o predeterminada de un país activo';end if;
   insert into public.currencies(code,name,active,symbol) values(code_value,label,enabled,symbol_value)
   on conflict(code) do update set name=excluded.name,active=excluded.active,symbol=excluded.symbol;
  end if;
 else raise exception 'Operación global no válida';end if;
 return '{}';
end $$;

alter function access_private.partners(uuid,text,jsonb) rename to partners_before_partner_currency;
create or replace function access_private.partners(c uuid, action text, data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare q text;typ text;st text;country_value text;currency_value text;pg integer;cnt bigint;sort text;dir text;res jsonb;result jsonb;pid uuid;chosen_country text;chosen_currency text;
begin
 if auth.uid() is null or not(access_private.partner_read(c,'supplier') or access_private.partner_read(c,'customer')) then raise exception 'Socios no autorizados' using errcode='42501';end if;
 if action='list' then
  q:=left(coalesce(data->>'query',''),120);typ:=coalesce(data->>'type','');st:=coalesce(data->>'status','');country_value:=coalesce(data->>'country','');currency_value:=coalesce(data->>'currency','');pg:=greatest(1,least(coalesce((data->>'page')::int,1),100000));
  sort:=case when data->>'sort' in('code','alternate_code','name','partner_type','courier_tariff_mode','phone','active','country_code','usual_currency_code') then data->>'sort' else 'name' end;dir:=case when data->>'direction'='desc' then 'desc' else 'asc' end;
  select count(*) into cnt from public.business_partners b where b.company_id=c and ((b.is_customer and access_private.partner_read(c,'customer')) or (b.is_supplier and access_private.partner_read(c,'supplier')) or (b.is_courier and access_private.partner_read(c,'courier'))) and(typ='' or (typ='customer' and b.is_customer and access_private.partner_read(c,'customer')) or (typ='supplier' and b.is_supplier and access_private.partner_read(c,'supplier')) or (typ='courier' and b.is_courier and access_private.partner_read(c,'courier'))) and(st='' or b.active=(st='active')) and(country_value='' or b.country_code=country_value) and(currency_value='' or b.usual_currency_code=currency_value) and(q='' or concat_ws(' ',b.code,b.alternate_code,b.name,b.phone,b.phone_secondary,b.whatsapp,b.instagram,b.facebook,b.tax_id,case when typ in('customer','supplier') then (select string_agg(a.address,chr(32)) from public.partner_addresses a where a.company_id=b.company_id and a.partner_id=b.id) end) ilike '%'||q||'%');
  execute format('select coalesce(jsonb_agg(to_jsonb(z)),''[]'') from(select * from public.business_partners b where b.company_id=$1 and ((b.is_customer and access_private.partner_read($1,''customer'')) or (b.is_supplier and access_private.partner_read($1,''supplier'')) or (b.is_courier and access_private.partner_read($1,''courier''))) and($2='''' or ($2=''customer'' and b.is_customer and access_private.partner_read($1,''customer'')) or ($2=''supplier'' and b.is_supplier and access_private.partner_read($1,''supplier'')) or ($2=''courier'' and b.is_courier and access_private.partner_read($1,''courier''))) and($3='''' or b.active=($3=''active'')) and($4='''' or concat_ws('' '',b.code,b.alternate_code,b.name,b.phone,b.phone_secondary,b.whatsapp,b.instagram,b.facebook,b.tax_id,case when $2 in (''customer'',''supplier'') then (select string_agg(a.address,chr(32)) from public.partner_addresses a where a.company_id=b.company_id and a.partner_id=b.id) end) ilike ''%%''||$4||''%%'') and($5='''' or b.country_code=$5) and($6='''' or b.usual_currency_code=$6) order by %I %s,id limit 25 offset $7)z',sort,dir) into res using c,typ,st,q,country_value,currency_value,(pg-1)*25;
  return jsonb_build_object('rows',res,'total',cnt,'currency',(select currency from public.companies where id=c),'price_lists',coalesce((select jsonb_agg(to_jsonb(pl) order by pl.name) from public.price_lists pl where pl.company_id=c and pl.active),'[]'),'default_price_list',access_private.default_customer_price_list(c),'canManage',public.company_permission(c,'manage'),'supplierRead',access_private.partner_read(c,'supplier'),'customerRead',access_private.partner_read(c,'customer'));
 end if;
 if action='save' then
  pid:=nullif(data->>'id','')::uuid;chosen_country:=nullif(data->>'country_code','');chosen_currency:=nullif(data->>'usual_currency_code','');
  if data ? 'country_code' and chosen_country is not null and not exists(select 1 from public.countries x where x.code=chosen_country and (x.active or exists(select 1 from public.business_partners b where b.company_id=c and b.id=pid and b.country_code=x.code))) then raise exception 'Selecciona un país activo';end if;
  if data ? 'usual_currency_code' and chosen_currency is not null and not exists(select 1 from public.currencies x where x.code=chosen_currency and (x.active or exists(select 1 from public.business_partners b where b.company_id=c and b.id=pid and b.usual_currency_code=x.code))) then raise exception 'Selecciona una moneda activa';end if;
  result:=access_private.partners_before_partner_currency(c,action,data);pid:=(result->>'id')::uuid;
  update public.business_partners set country_code=case when data ? 'country_code' then chosen_country else country_code end,usual_currency_code=case when data ? 'usual_currency_code' then chosen_currency else usual_currency_code end where company_id=c and id=pid;
  return result;
 end if;
 return access_private.partners_before_partner_currency(c,action,data);
end $$;

create or replace function public.partners(p_company uuid,p_action text,p_data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$select access_private.partners(p_company,p_action,p_data)$$;
revoke all on function access_private.partners(uuid,text,jsonb),access_private.partners_before_partner_currency(uuid,text,jsonb) from public,anon;
grant execute on function access_private.partners(uuid,text,jsonb),access_private.partners_before_partner_currency(uuid,text,jsonb) to authenticated,service_role;
notify pgrst,'reload schema';
