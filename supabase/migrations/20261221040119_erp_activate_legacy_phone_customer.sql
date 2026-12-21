create function public.erp_activate_legacy_web_customer(p_company uuid, p_partner uuid, p_email text, p_verified_phone text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  target public.business_partners%rowtype;
  verified_user uuid;
  verified_email text := lower(btrim(p_email));
  verified_phone text := regexp_replace(coalesce(p_verified_phone,''),'[^0-9]','','g');
begin
  if auth.uid() is null or not coalesce(public.company_permission(p_company,'manage','sales'),false)
    or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise insufficient_privilege; end if;
  if length(verified_phone)=11 and left(verified_phone,3)='502' then verified_phone:=substr(verified_phone,4); end if;
  if not coalesce(length(verified_email) between 5 and 254 and verified_phone ~ '^[0-9]{8}$',false) then
    raise exception 'Confirma el teléfono registrado y el correo verificado' using errcode='22023';
  end if;
  select u.id into verified_user from auth.users u
  where lower(btrim(u.email))=verified_email and u.email_confirmed_at is not null
    and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<now())
  for share;
  if verified_user is null then
    raise exception 'El cliente debe confirmar su correo en OHANA WEB' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company::text,0));
  select b.* into target from public.business_partners b
    where b.company_id=p_company and b.id=p_partner and b.active and b.is_customer for update;
  if not found or not exists (
    select from unnest(array[target.phone,target.phone_secondary,target.whatsapp]) f(value)
    where regexp_replace(f.value,'[^0-9]','','g') in (verified_phone,'502'||verified_phone)
  ) then
    raise exception 'El teléfono comprobado no corresponde a la ficha seleccionada' using errcode='22023';
  end if;
  if exists (
    select from public.business_partners b where b.company_id=p_company and b.id<>p_partner and
      (lower(btrim(b.email))=verified_email or exists (
        select from unnest(array[b.phone,b.phone_secondary,b.whatsapp]) f(value)
        where regexp_replace(f.value,'[^0-9]','','g') in (verified_phone,'502'||verified_phone)
      ))
  ) or exists (
    select from access_private.web_customer_links l where l.company_id=p_company
      and ((l.user_id=verified_user and l.partner_id<>p_partner) or (l.partner_id=p_partner and l.user_id<>verified_user))
  ) or coalesce(lower(btrim(target.email)),'') not in ('',verified_email) then
    raise exception 'La identidad requiere revisión administrativa' using errcode='23505';
  end if;
  if coalesce(btrim(target.email),'')='' then
    update public.business_partners set email=verified_email where company_id=p_company and id=p_partner;
  end if;
  perform public.web_link_customer(p_company,verified_user,p_partner);
end;
$$;
revoke all on function public.erp_activate_legacy_web_customer(uuid,uuid,text,text) from public,anon;
grant execute on function public.erp_activate_legacy_web_customer(uuid,uuid,text,text) to authenticated;
