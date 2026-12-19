create or replace function public.web_catalog_v1(p_company uuid)
returns jsonb language sql stable security definer set search_path = '' as $function$

  with commercial as materialized (
    select p.id, p.web_category_id, coalesce(nullif(btrim(p.web_name), ''), p.name) as web_name, p.web_summary,
      p.description, p.web_ingredients, p.web_benefits, p.web_directions,
      p.web_storage, p.web_delivery, p.company_id, p.photo_path, p.web_gallery_paths, p.web_display_order, p.web_published_on, presentations.items
    from public.company_settings settings
    join public.companies company on company.id = settings.company_id and company.active
    join public.corporations corporation on corporation.id = company.corporation_id and corporation.active
    join public.products p on p.company_id = company.id
    join public.web_categories category
      on category.company_id = p.company_id and category.id = p.web_category_id and category.active
    cross join lateral (
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'name', v.name, 'weight_min', v.weight_min, 'weight_max', v.weight_max,
        'price', pricing.amount,
        'availability', case
          when coalesce(balance.on_hand - balance.blocked - balance.reserved, 0) > 0 then 'Disponible'
          when v.allow_preorder then 'Consultar disponibilidad'
          else 'Agotado' end
      ) order by v.name, v.id) items
      from public.product_variants v
      cross join lateral (select access_private.base_sale_price(v.company_id, v.id) amount) pricing
      left join public.inventory_balances balance
        on balance.company_id = v.company_id and balance.item_kind = 'variant' and balance.item_id = v.id
      where v.company_id = p.company_id and v.product_id = p.id and v.active and v.published
        and nullif(btrim(v.name), '') is not null
        and pricing.amount > 0 and pricing.amount < 'Infinity'::numeric
    ) presentations
    where company.id = p_company and settings.details #>> '{store,catalog_v1_enabled}' = 'true'
      and p.published and p.active and p.available_for_sale and not p.is_intermediate
      and presentations.items is not null
  )
  select jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug,
        'description', c.description, 'show_on_home', c.show_on_home,
        'photo_path', case when starts_with(c.photo_path, c.company_id::text || '/') then c.photo_path end)
        order by c.display_order nulls last, lower(c.name), c.id)
      from public.web_categories c
      where c.company_id = p_company
        and exists (select 1 from commercial p where p.web_category_id = c.id)
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'category_id', web_category_id, 'name', web_name, 'summary', web_summary,
        'description', description, 'ingredients', web_ingredients, 'benefits', web_benefits,
        'directions', web_directions, 'storage', web_storage, 'delivery', web_delivery, 'display_order', web_display_order,
        'photo_path', case when starts_with(photo_path, company_id::text || '/') then photo_path end,
        'gallery_paths', array(select image from unnest(web_gallery_paths) image where starts_with(image, company_id::text || '/')),
        'published_on', web_published_on, 'variants', items
      ) order by web_display_order nulls last, lower(web_name), id)
      from commercial
    ), '[]'::jsonb)
  );
$function$;

create or replace function access_private.public_asset(path text, bucket text)
returns boolean language sql stable security definer set search_path = '' as $function$
  select case
    when bucket = 'company-logos' then exists (
      select 1 from public.companies co where co.logo_path = path
        and starts_with(path, co.id::text || '/') and access_private.is_public_store(co.id)
    )
    when bucket = 'catalog-images' then exists (
      select 1 from public.products p where p.photo_path = path
        and starts_with(path, p.company_id::text || '/') and p.active and p.published
        and access_private.is_public_store(p.company_id)
    ) or exists (
      select 1 from public.companies co
      cross join lateral (select public.web_catalog_v1(co.id) as catalog) web
      where co.id = case when split_part(path, '/', 1) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then split_part(path, '/', 1)::uuid end
      and (exists (select 1 from jsonb_array_elements(web.catalog->'categories') category where category->>'photo_path' = path)
        or exists (select 1 from jsonb_array_elements(web.catalog->'products') product
          where product->>'photo_path' = path or (product->'gallery_paths') ? path))
    )
    else false
  end;
$function$;
