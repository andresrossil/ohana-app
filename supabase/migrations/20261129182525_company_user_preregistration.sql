create table access_private.company_user_preregistrations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  email text not null check (email = lower(btrim(email)) and length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
  full_name text not null check (length(btrim(full_name)) between 1 and 120),
  phone text not null default '' check (phone = '' or phone ~ '^[+][1-9][0-9]{6,14}$'),
  suspended_user uuid references auth.users(id) on delete set null,
  saved_role text,
  saved_modules jsonb not null default '[]',
  unique (company_id, email)
);
alter table access_private.company_user_preregistrations enable row level security;
revoke all on access_private.company_user_preregistrations from public, anon, authenticated;

create function access_private.company_user_registration(p_company uuid, p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  registration access_private.company_user_preregistrations%rowtype;
  target uuid;
  email_address text := lower(btrim(p_data->>'email'));
  member_role text;
  permissions jsonb;
begin
  if not access_private.company_permission(p_company, 'manage') then
    raise exception 'Sin permiso para administrar esta empresa' using errcode = '42501';
  end if;

  if p_action = 'list' then
    return jsonb_build_object(
      'company', (select name from public.companies where id = p_company),
      'records', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'email', r.email, 'name', r.full_name, 'phone', r.phone,
        'status', case when m.user_id is not null then 'active'
                       when r.saved_role is not null then 'inactive'
                       when u.id is not null then 'permissions' else 'registration' end
      ) order by r.full_name, r.email)
      from access_private.company_user_preregistrations r
      left join auth.users u on lower(u.email) = r.email and u.email_confirmed_at is not null
      left join public.company_members m on m.company_id = r.company_id and m.user_id = u.id
      where r.company_id = p_company), '[]'::jsonb)
    );
  end if;

  -- Serialize mutations for the same company, including simultaneous suspensions.
  perform 1 from public.companies where id = p_company for no key update;
  if not access_private.company_permission(p_company, 'manage') then
    raise exception 'Sin permiso para administrar esta empresa' using errcode = '42501';
  end if;

  if p_data->>'id' is not null then
    select * into strict registration from access_private.company_user_preregistrations
    where company_id = p_company and id = (p_data->>'id')::uuid;
  end if;

  if p_action = 'save' then
    if registration.id is null then
      if exists (
        select 1 from public.company_members m join auth.users u on u.id = m.user_id
        where m.company_id = p_company and lower(u.email) = email_address
      ) then raise exception 'Este correo ya tiene acceso a esta empresa'; end if;
      insert into access_private.company_user_preregistrations(company_id,email,full_name,phone)
      values(p_company,email_address,btrim(p_data->>'name'),coalesce(p_data->>'phone',''));
    else
      if registration.email <> email_address and (registration.saved_role is not null or exists(
        select 1 from auth.users where lower(email) = registration.email and email_confirmed_at is not null
      )) then
        raise exception 'El correo ya está vinculado a una cuenta verificada';
      end if;
      update access_private.company_user_preregistrations
      set email = email_address, full_name = btrim(p_data->>'name'), phone = coalesce(p_data->>'phone','')
      where id = registration.id;
    end if;
  elsif p_action = 'cancel' then
    if registration.id is null or registration.saved_role is not null or exists (
      select 1 from public.company_members m join auth.users u on u.id = m.user_id
      where m.company_id = p_company and lower(u.email) = registration.email
    ) then raise exception 'Solo puedes cancelar registros pendientes'; end if;
    delete from access_private.company_user_preregistrations where id = registration.id;
  elsif p_action in ('deactivate', 'reactivate') then
    if p_action = 'deactivate' then
      select u.id, lower(u.email) into target, email_address from auth.users u
      where u.id = (p_data->>'user')::uuid;
    else
      target := registration.suspended_user;
      email_address := registration.email;
      if target is null or registration.saved_role is null or not exists (
        select 1 from auth.users where id = target and lower(email) = email_address
        and email_confirmed_at is not null
      ) then raise exception 'La cuenta vinculada ya no está disponible'; end if;
    end if;
    if target is null or target = auth.uid() then
      raise exception 'No puedes modificar este acceso' using errcode = '42501';
    end if;
    if p_action = 'deactivate' then
      select role into member_role from public.company_members
      where company_id = p_company and user_id = target for update;
      if not found then raise exception 'El usuario no tiene acceso directo a esta empresa'; end if;
      if exists (
        select 1 from public.companies c join public.corporation_members cm on cm.corporation_id = c.corporation_id
        where c.id = p_company and cm.user_id = target
      ) then raise exception 'El acceso de este usuario se administra desde la corporación'; end if;
      if member_role = 'admin' and not exists (
        select 1 from public.company_members where company_id = p_company and user_id <> target and role = 'admin'
        union all
        select 1 from public.companies c join public.corporation_members cm on cm.corporation_id = c.corporation_id
        where c.id = p_company and cm.user_id <> target
      ) then raise exception 'Debe permanecer al menos un administrador'; end if;
      select coalesce(jsonb_agg(to_jsonb(a)), '[]') into permissions
      from public.company_module_access a where company_id = p_company and user_id = target;
      insert into access_private.company_user_preregistrations(company_id,email,full_name,suspended_user,saved_role,saved_modules)
      values(p_company,email_address,coalesce(
        (select nullif(btrim(display_name),'') from public.user_profiles where user_id = target),
        left(email_address,120)),target,member_role,permissions)
      on conflict(company_id,email) do update set
        suspended_user = excluded.suspended_user, saved_role = excluded.saved_role, saved_modules = excluded.saved_modules;
      delete from public.company_members where company_id = p_company and user_id = target;
    else
      insert into public.company_members(company_id,user_id,role)
      values(p_company,target,registration.saved_role) on conflict do nothing;
      if found then
        insert into public.company_module_access(company_id,user_id,module,can_read,can_write)
        select p_company,target,a.module,a.can_read,a.can_write
        from jsonb_to_recordset(registration.saved_modules) as a(module text,can_read boolean,can_write boolean);
      end if;
      update access_private.company_user_preregistrations
      set suspended_user = null, saved_role = null, saved_modules = '[]' where id = registration.id;
    end if;
  else
    raise exception 'Acción inválida';
  end if;
  return '{}'::jsonb;
exception when unique_violation then
  raise exception 'Este correo ya está registrado para esta empresa';
end;
$$;

create function public.company_user_registration(p_company uuid, p_action text, p_data jsonb default '{}')
returns jsonb language sql security invoker set search_path = '' as $$
  select access_private.company_user_registration(p_company, p_action, p_data)
$$;
revoke all on function public.company_user_registration(uuid,text,jsonb),
  access_private.company_user_registration(uuid,text,jsonb) from public, anon;
grant execute on function public.company_user_registration(uuid,text,jsonb),
  access_private.company_user_registration(uuid,text,jsonb) to authenticated;
