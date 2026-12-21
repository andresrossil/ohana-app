begin;
do $$
declare
  c uuid;
  u uuid:=gen_random_uuid(); admin_user uuid; candidate uuid; p uuid; code_before text;
  mail text:=u::text||'@example.invalid';
begin
  select s.company_id into strict c from public.company_settings s
    where s.details #>> '{store,catalog_v1_enabled}'='true' order by s.company_id limit 1;
  insert into public.business_partners(company_id,partner_type,name,phone)
    values(c,'customer','QA cuenta histórica temporal','00009671') returning id,code into p,code_before;
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data,role,aud)
    values(u,mail,null,'{"full_name":"QA cuenta histórica temporal","whatsapp":"00009671"}','authenticated','authenticated');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  begin
    perform public.erp_activate_legacy_web_customer(c,p,mail,'00009671');
    raise exception 'Cliente sin permiso activó su ficha';
  exception when insufficient_privilege then null;
  end;
  for candidate in select id from auth.users where email_confirmed_at is not null loop
    perform set_config('request.jwt.claims',jsonb_build_object('sub',candidate,'role','authenticated')::text,true);
    if public.company_permission(c,'manage','sales') then admin_user:=candidate; exit; end if;
  end loop;
  assert admin_user is not null;
  begin
    perform public.erp_activate_legacy_web_customer(c,p,mail,'00009671');
    raise exception 'Se aceptó el correo sin confirmar';
  exception when invalid_parameter_value then null;
  end;
  update auth.users set email_confirmed_at=now() where id=u;
  begin
    perform public.erp_activate_legacy_web_customer(c,p,mail,'00009672');
    raise exception 'Se aceptó un teléfono distinto';
  exception when invalid_parameter_value then null;
  end;
  perform public.erp_activate_legacy_web_customer(c,p,mail,'+502 0000-9671');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  assert access_private.commercial_partner(c)=p;
  assert exists(select from public.business_partners b where b.id=p and b.code=code_before and b.email=mail);
  assert not public.web_checkout_enabled(c);
end $$;
rollback;
select 'passed' as result;
