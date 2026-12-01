create function access_private.delete_unused_material(p_company uuid, p_material uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(public.company_permission(p_company, 'write', 'catalog'), false) then
    raise exception 'No tienes permiso para eliminar materiales' using errcode = '42501';
  end if;

  perform 1 from public.raw_materials
    where company_id = p_company and id = p_material for update;
  if not found then return 'missing'; end if;

  if exists (
    select 1 from access_private.purchase_receipt_documents
    where company_id = p_company
      and draft->'lines' @> jsonb_build_array(jsonb_build_object('material', p_material))
  ) then return 'linked'; end if;

  begin
    delete from public.inventory_balances
      where company_id = p_company and item_kind = 'material' and item_id = p_material
        and on_hand = 0 and blocked = 0 and reserved = 0;
    delete from public.presentations where company_id = p_company and raw_material_id = p_material;
    delete from public.raw_materials where company_id = p_company and id = p_material;
  exception when foreign_key_violation then
    return 'linked';
  end;
  return 'deleted';
end $$;
revoke all on function access_private.delete_unused_material(uuid, uuid) from public, anon, authenticated;
grant execute on function access_private.delete_unused_material(uuid, uuid) to authenticated;

create function public.delete_unused_material(p_company uuid, p_material uuid)
returns text language sql security invoker set search_path = '' as $$
  select access_private.delete_unused_material(p_company, p_material);
$$;
revoke all on function public.delete_unused_material(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_unused_material(uuid, uuid) to authenticated;

-- Purchase drafts store their lines in JSON. Lock newly referenced materials as a foreign key would.
create function access_private.guard_purchase_draft_materials()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  previous_lines jsonb := '[]';
  material_id uuid;
begin
  if new.state is distinct from 'draft' then return new; end if;
  if tg_op = 'UPDATE' then previous_lines := coalesce(old.draft->'lines', '[]'); end if;
  for material_id in
    select distinct (line->>'material')::uuid from jsonb_array_elements(new.draft->'lines') as line
    where not previous_lines @> jsonb_build_array(jsonb_build_object('material', line->>'material'))
    order by 1
  loop
    perform 1 from public.raw_materials
      where company_id = new.company_id and id = material_id for key share;
    if not found then raise exception 'Hay un material que ya no está disponible en el catálogo'; end if;
  end loop;
  return new;
end $$;
revoke all on function access_private.guard_purchase_draft_materials() from public, anon, authenticated;
create trigger guard_purchase_draft_materials
  before insert or update of draft on access_private.purchase_receipt_documents
  for each row execute function access_private.guard_purchase_draft_materials();
