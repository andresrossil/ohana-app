create or replace function access_private.validate_web_publication()
returns trigger language plpgsql security definer set search_path = '' as $function$

begin
  if not new.published then return new; end if;
  if tg_op = 'UPDATE'
    and new.published is not distinct from old.published
    and new.web_category_id is not distinct from old.web_category_id
    and new.web_name is not distinct from old.web_name then
    return new;
  end if;

  if not exists (
    select 1 from public.web_categories c
    where c.id = new.web_category_id and c.company_id = new.company_id and c.active
  ) then
    raise check_violation using message = 'Selecciona una categoría web activa antes de publicar.';
  end if;
  if not exists (
    select 1 from public.product_variants v
    cross join lateral (select access_private.base_sale_price(v.company_id, v.id) amount) pricing
    where v.company_id = new.company_id and v.product_id = new.id and v.active and v.published
      and nullif(btrim(v.name), '') is not null and pricing.amount > 0 and pricing.amount < 'Infinity'::numeric
  ) then
    raise check_violation using message = 'El producto necesita una presentación publicada con precio de venta válido.';
  end if;
  return new;
end;
$function$;

