-- Keep the historical implementation callable by the transactional receipt path only.
create or replace function public.operations(p_company uuid,p_action text,p_key uuid default null,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if p_action in ('receive','receive_document') then
    raise exception 'Abre Compras y confirma la recepción del borrador completo';
  end if;
  return access_private.operations(p_company,p_action,p_key,p_data);
end $$;

create function access_private.require_material_purchase_fund()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if new.classification is not distinct from old.classification then return new; end if;
  end if;
  if not exists (
    select 1 from public.material_types t join public.purchase_funds f on f.company_id=t.company_id and f.id=t.purchase_fund_id
    join public.companies c on c.id=t.company_id and c.currency=f.currency
    where t.company_id=new.company_id and t.key=new.classification and f.active
  ) then raise exception 'Selecciona un tipo de material asociado a un fondo activo de la empresa'; end if;
  return new;
end $$;
revoke all on function access_private.require_material_purchase_fund() from public,anon,authenticated;
create trigger require_material_purchase_fund before insert or update of classification on public.raw_materials
  for each row execute function access_private.require_material_purchase_fund();
