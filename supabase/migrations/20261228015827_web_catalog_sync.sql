create table access_private.web_catalog_sync (
  company_id uuid primary key references public.companies(id),
  automatic boolean not null default true,
  hours integer not null default 2 check(hours between 1 and 168),
  next_at timestamptz not null default (now()+interval '2 hours'),
  last_success timestamptz,
  pending boolean not null default false,
  run_key text,
  started_at timestamptz,
  status text not null default 'pending' check(status in ('pending','running','completed','error')),
  error text
);
alter table access_private.web_catalog_sync enable row level security;
revoke all on access_private.web_catalog_sync from public, anon, authenticated;

create function public.web_catalog_sync_admin(p_company uuid,p_action text default 'read',p_automatic boolean default null,p_hours integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s access_private.web_catalog_sync;
begin
  if auth.uid() is null or p_company is distinct from 'a660e7dc-bdc5-4f7c-a9bb-02946ef3fe70'::uuid
     or public.company_permission(p_company,'manage') is not true then
    raise exception 'Sin permiso de sincronización' using errcode='42501';
  end if;
  if p_action not in ('read','save','request') or p_action is null then raise exception 'Acción no válida'; end if;
  if p_action <> 'read' then
    insert into access_private.web_catalog_sync(company_id) values(p_company) on conflict do nothing;
  end if;
  if p_action='save' then
    if p_hours is null or p_hours not between 1 and 168 or p_automatic is null then raise exception 'Frecuencia no válida'; end if;
    update access_private.web_catalog_sync
    set automatic=p_automatic,hours=p_hours,
        next_at=case when automatic is distinct from p_automatic or hours<>p_hours then now()+make_interval(hours=>p_hours) else next_at end
    where company_id=p_company;
  elsif p_action='request' then
    update access_private.web_catalog_sync set pending=true,status='pending',error=null
    where company_id=p_company and (run_key is null or started_at < now()-interval '60 minutes');
  end if;
  select * into s from access_private.web_catalog_sync where company_id=p_company;
  return jsonb_build_object('automatic',coalesce(s.automatic,true),'hours',coalesce(s.hours,2),
    'next_at',case when coalesce(s.automatic,true) then s.next_at end,
    'last_success',s.last_success,'status',coalesce(s.status,'pending'),'error',s.error);
end $$;

create function public.web_catalog_sync_worker(p_company uuid,p_action text,p_run text,p_force boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s access_private.web_catalog_sync;
begin
  if p_run is null or p_run !~ '^[0-9]+:[0-9]+$' then raise exception 'Ejecución no válida'; end if;
  if p_action='claim' then
    insert into access_private.web_catalog_sync(company_id) values(p_company) on conflict do nothing;
    select * into s from access_private.web_catalog_sync where company_id=p_company for update;
    if s.run_key is not null and s.started_at >= now()-interval '60 minutes' then
      return jsonb_build_object('claimed',s.run_key=p_run);
    end if;
    if (not p_force and not s.pending and not (s.automatic and s.next_at<=now())) then
      if s.run_key is not null then
        update access_private.web_catalog_sync set run_key=null,started_at=null,status='error',
          error='La publicación anterior no informó su resultado.' where company_id=p_company;
      end if;
      return '{"claimed":false}'::jsonb;
    end if;
    update access_private.web_catalog_sync
    set pending=false,run_key=p_run,started_at=now(),status='running',error=null
    where company_id=p_company;
    return '{"claimed":true}'::jsonb;
  elsif p_action in ('complete','fail') then
    update access_private.web_catalog_sync
    set run_key=null,started_at=null,
        status=case when p_action='complete' then 'completed' else 'error' end,
        error=case when p_action='fail' then 'Falló la compilación o publicación. Revisa GitHub Actions.' end,
        last_success=case when p_action='complete' then now() else last_success end,
        next_at=now()+make_interval(hours=>hours)
    where company_id=p_company and run_key=p_run;
    return jsonb_build_object('recorded',found);
  end if;
  raise exception 'Acción no válida';
end $$;
revoke all on function public.web_catalog_sync_admin(uuid,text,boolean,integer) from public,anon,authenticated;
grant execute on function public.web_catalog_sync_admin(uuid,text,boolean,integer) to authenticated;
revoke all on function public.web_catalog_sync_worker(uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.web_catalog_sync_worker(uuid,text,text,boolean) to service_role;
insert into access_private.web_catalog_sync(company_id)
select id from public.companies where id='a660e7dc-bdc5-4f7c-a9bb-02946ef3fe70' on conflict do nothing;
