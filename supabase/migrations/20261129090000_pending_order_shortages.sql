-- Read-only demand from pending commercial drafts, excluding already reserved quantities.
create function public.pending_order_shortages(p_company uuid)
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
    )
    select jsonb_agg(to_jsonb(r) order by r.unit,r.shortage desc,r.product,r.variant,r.variant_id) from result r
  ),'[]'::jsonb);
end $$;
revoke all on function public.pending_order_shortages(uuid) from public,anon;
grant execute on function public.pending_order_shortages(uuid) to authenticated;

-- Attach structured data to the existing stock rejection; the validation and posting stay intact.
do $$
declare definition text:=pg_get_functiondef('access_private.sales_fulfillment(uuid,text,uuid,jsonb)'::regprocedure);
  marker text:=$marker$raise exception 'El pedido sigue en borrador. Revisa estas existencias:%', E'\n'||shortages;$marker$;
begin
  if strpos(definition,marker)=0 then raise exception 'No se encontró el aviso existente de inventario'; end if;
  execute replace(definition,marker,$patch$
      raise exception 'El pedido sigue en borrador. Revisa estas existencias:%', E'\n'||shortages
        using detail=(select jsonb_agg(jsonb_build_object(
          'product',p.name,'variant',access_private.variant_label(to_jsonb(v)),'sku',v.sku,
          'demand',l.quantity,'available',greatest(0,coalesce(b.on_hand-b.blocked-b.reserved,0)),
          'unit','ud') order by l.description,l.id)::text
        from public.order_lines l
        join public.product_variants v on v.company_id=l.company_id and v.id=l.variant_id
        join public.products p on p.company_id=v.company_id and p.id=v.product_id
        left join public.inventory_balances b on b.company_id=l.company_id and b.item_kind='variant' and b.item_id=l.variant_id
        where l.company_id=c and l.order_id=so.id and l.quantity>0 and l.quantity>coalesce(b.on_hand-b.blocked-b.reserved,0));
$patch$);
end $$;
