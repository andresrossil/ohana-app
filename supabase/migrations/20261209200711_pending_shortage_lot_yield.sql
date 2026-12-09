-- Add an informational, variant-scoped production yield to the existing shortage report.
-- This does not create production documents or change inventory.
create or replace function public.pending_order_shortages(p_company uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(public.company_permission(p_company,'read','sales'),false)
    or not coalesce(public.company_permission(p_company,'read','inventory'),false) then
    raise exception 'Consulta no autorizada' using errcode='42501';
  end if;
  return coalesce((
    with order_demand as (
      select l.variant_id,o.id,o.number,o.created_at,o.customer_snapshot->>'name' customer,
        sum(greatest(l.quantity-l.reserved_quantity,0)) quantity
      from public.sales_orders o join public.order_lines l on l.company_id=o.company_id and l.order_id=o.id
      where o.company_id=p_company and o.status='pending' and o.fulfillment_stage='draft'
        and l.quantity>l.reserved_quantity
      group by l.variant_id,o.id
    ), demand as (
      select variant_id,sum(quantity) quantity,
        jsonb_agg(to_jsonb(d)-'variant_id' order by d.created_at,d.id) orders
      from order_demand d group by variant_id
    ), shortages as (
      select p.id product_id,p.name product,v.id variant_id,v.sku,
        access_private.variant_label(to_jsonb(v)) variant,'ud' unit,d.quantity demand,d.orders,
        coalesce(b.on_hand-b.blocked-b.reserved,0) available,coalesce(b.blocked,0) registered
      from demand d join public.product_variants v on v.company_id=p_company and v.id=d.variant_id
      join public.products p on p.company_id=v.company_id and p.id=v.product_id
      left join public.inventory_balances b on b.company_id=p_company and b.item_kind='variant' and b.item_id=v.id
      where d.quantity>coalesce(b.on_hand-b.blocked-b.reserved,0)
    ), result as (
      select s.*,s.available-s.demand projected,s.demand-s.available shortage,
        coalesce(x.quantity,0) theoretical,
        greatest(0,s.demand-s.available-s.registered-coalesce(x.quantity,0)) after_curing
      from shortages s
      left join lateral (
        select sum((line->>'quantity')::numeric) quantity
        from public.production_batches pb
        cross join lateral jsonb_array_elements(pb.preliminary_outputs) line
        where pb.company_id=p_company and pb.product_id=s.product_id and pb.state='curing'
          and public.company_permission(p_company,'read','production')
          and line->>'variant'=s.variant_id::text
          and not exists(select 1 from public.batch_outputs o where o.company_id=p_company and o.batch_id=pb.id and o.quantity>0)
      ) x on true
    ), with_yield as (
      select r.*,y.yield_per_lot
      from result r
      left join lateral (
        select case when count(*)=1 then max(candidate.yield_per_lot) end yield_per_lot
        from (
          select case
            when f.production_mode='fixed' and coalesce(f.estimated_units,f.standard_yield)>0
              then coalesce(f.estimated_units,f.standard_yield)
            when f.production_mode='fixed' and f.estimated_final_weight_g>0
              and f.quantity_per_unit>0 and eu.dimension='mass' and eu.base_factor>0
              then f.estimated_final_weight_g/(f.quantity_per_unit*eu.base_factor)
            when f.production_mode='variable_weight' and variants.active_count=1
              and v.weight_min>0 and v.weight_min=v.weight_max and f.estimated_final_weight_g>0
              then f.estimated_final_weight_g/v.weight_min
            else null
          end yield_per_lot
          from public.formulas f
          join public.product_variants v on v.company_id=p_company and v.id=r.variant_id and v.product_id=r.product_id
          join lateral (
            select count(*) active_count from public.product_variants active_variant
            where active_variant.company_id=p_company and active_variant.product_id=r.product_id and active_variant.active
          ) variants on true
          left join public.units eu on eu.company_id=f.company_id and eu.id=f.estimate_unit_id
          where f.company_id=p_company and f.product_id=r.product_id and f.state='current'
            and coalesce(public.company_permission(p_company,'read','production'),false)
            and (f.estimate_variant_id=v.id or (f.estimate_variant_id is null and variants.active_count=1))
        ) candidate
      ) y on true
    )
    select jsonb_agg(to_jsonb(r) order by r.unit,r.shortage desc,r.product,r.variant,r.variant_id) from with_yield r
  ),'[]'::jsonb);
end $$;
