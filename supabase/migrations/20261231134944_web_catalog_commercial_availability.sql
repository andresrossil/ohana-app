-- Keep the public catalog projection and permissions. Production is evaluated
-- by company and product, while sellable inventory stays presentation-specific.
do $migration$
declare
  definition text := pg_get_functiondef('public.web_catalog_v1(uuid)'::regprocedure);
  previous text := $old$when v.allow_preorder then 'Consultar disponibilidad'$old$;
  updated text := $new$when exists (
            select 1
            from public.production_batches batch
            where batch.company_id = p.company_id and batch.product_id = p.id
              and batch.state in ('in_progress', 'curing') and batch.finalized_at is null
          ) then 'En elaboración'$new$;
begin
  if strpos(definition, updated) > 0 then return; end if;
  if length(definition) - length(replace(definition, previous, '')) <> length(previous)
    or strpos(definition, 'coalesce(balance.on_hand - balance.blocked - balance.reserved, 0) > 0') = 0 then
    raise exception 'La consulta pública de catálogo no coincide con la versión esperada';
  end if;
  execute replace(definition, previous, updated);
end
$migration$;
