create table public.web_attribute_groups (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null check (length(btrim(name)) between 1 and 100),
  display_order integer not null default 0 check (display_order >= 0),
  active boolean not null default true,
  unique(company_id,id)
);
create unique index web_attribute_groups_name on public.web_attribute_groups(company_id,lower(btrim(name)));

create table public.web_attributes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  group_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 100),
  display_order integer not null default 0 check (display_order >= 0),
  show_on_product boolean not null default true,
  use_as_filter boolean not null default true,
  active boolean not null default true,
  icon text not null check (icon ~ '^[a-z0-9-]{1,70}$' or
    (length(icon) <= 100000 and icon ~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$')),
  foreign key(company_id,group_id) references public.web_attribute_groups(company_id,id)
);
create unique index web_attributes_name on public.web_attributes(company_id,group_id,lower(btrim(name)));
do $$
declare t text;
begin
  foreach t in array array['web_attribute_groups','web_attributes'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select, insert, update on public.%I to authenticated',t);
    execute format('create policy attribute_read on public.%I for select to authenticated using (public.company_permission(company_id,''read'',''catalog'') or public.company_permission(company_id,''manage''))',t);
    execute format('create policy attribute_insert on public.%I for insert to authenticated with check (public.company_permission(company_id,''manage''))',t);
    execute format('create policy attribute_update on public.%I for update to authenticated using (public.company_permission(company_id,''manage'')) with check (public.company_permission(company_id,''manage''))',t);
  end loop;
end $$;

alter table public.products add column web_attribute_ids uuid[] not null default '{}';

create function access_private.validate_web_attribute_ids() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if cardinality(new.web_attribute_ids) > 100 or
     cardinality(new.web_attribute_ids) <> (
       select count(*) from public.web_attributes a
       where a.company_id = new.company_id and a.id = any(new.web_attribute_ids)
     ) then
    raise exception 'Selecciona atributos web válidos de esta empresa';
  end if;
  return new;
end $$;
create trigger validate_web_attribute_ids before insert or update of web_attribute_ids, company_id
on public.products for each row execute function access_private.validate_web_attribute_ids();
revoke all on function access_private.validate_web_attribute_ids() from public, anon, authenticated;

create function public.web_catalog_attributes_v1(p_company uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  with published as materialized (
    select (item->>'id')::uuid as id
    from jsonb_array_elements(public.web_catalog_v1(p_company)->'products') item
  ), assignments as materialized (
    select p.id as product_id, a.id, a.name, a.icon, a.group_id, a.display_order, a.show_on_product, a.use_as_filter
    from published
    join public.products p on p.id=published.id and p.company_id=p_company
    join public.web_attributes a on a.company_id=p.company_id and a.id=any(p.web_attribute_ids) and a.active
    join public.web_attribute_groups g on g.company_id=a.company_id and g.id=a.group_id and g.active
    where a.show_on_product or a.use_as_filter
  )
  select jsonb_build_object(
    'groups', coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'display_order',g.display_order)
      order by g.display_order,lower(g.name),g.id) from public.web_attribute_groups g
      where g.company_id=p_company and exists(select 1 from assignments a where a.group_id=g.id)), '[]'::jsonb),
    'attributes', coalesce((select jsonb_agg(to_jsonb(a) order by a.display_order,lower(a.name),a.id)
      from (select distinct id,name,icon,group_id,display_order,show_on_product,use_as_filter from assignments) a), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(to_jsonb(p) order by p.product_id)
      from (select product_id,array_agg(id order by display_order,lower(name),id) as attribute_ids
            from assignments group by product_id) p), '[]'::jsonb)
  );
$$;
revoke all on function public.web_catalog_attributes_v1(uuid) from public, anon, authenticated;
grant execute on function public.web_catalog_attributes_v1(uuid) to anon, authenticated;
