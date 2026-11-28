-- Read-only projection for planning; receptions and quotations retain their existing sources.
create function public.supply_planning(p_company uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.company_permission(p_company,'read','inventory'),false) then
  raise exception 'Planificación no autorizada' using errcode='42501';
 end if;
 return jsonb_build_object('currency',(select currency from public.companies where id=p_company),'articles',coalesce((
  with articles as (
   select m.id,'material' kind,m.name,m.sku,m.classification,o.name origin,
    u.id unit_id,u.symbol unit,m.minimum_stock minimum,m.maximum_stock maximum,
    coalesce(public.catalog_key(o.name),'') not in ('fabricado','fabricado por mi','fabricado por mí') auto_purchase
   from public.raw_materials m
   join public.units u on u.company_id=m.company_id and u.id=m.unit_id
   left join public.catalog_origins o on o.company_id=m.company_id and o.id=m.origin_id
   where m.company_id=p_company and m.active
   union all
   select v.id,'variant',p.name||' · '||access_private.variant_label(to_jsonb(v)),v.sku,'Producto',o.name,
    null::uuid,'ud',case when (select count(*) from public.product_variants x
      where x.company_id=p.company_id and x.product_id=p.id and x.active)=1 then p.minimum_stock end,null::numeric,true
   from public.products p
   join public.product_variants v on v.company_id=p.company_id and v.product_id=p.id and v.active
   join public.catalog_origins o on o.company_id=p.company_id and o.id=p.origin_id
   where p.company_id=p_company and p.active and public.catalog_key(o.name) in ('comprado','comprado por mi','comprado por mí')
  )
  select jsonb_agg(to_jsonb(a)||jsonb_build_object(
   'physical',coalesce(b.on_hand,0),'reserved',coalesce(b.reserved,0),
   'available',coalesce(b.on_hand-b.reserved-b.blocked,0),
   'last',r.snapshot,'offers',coalesce(q.offers,'[]'::jsonb)) order by a.name,a.id)
  from articles a
  left join public.inventory_balances b on b.company_id=p_company and b.item_kind=a.kind and b.item_id=a.id
  left join lateral (
   select jsonb_build_object('supplier',s.name,'supplier_id',r.supplier_id,'presentation',p.name,
    'presentation_id',r.presentation_id,'date',r.received_on,'quantity',r.quantity,'unit',u.symbol,
    'amount',r.amount,'currency',r.currency,'unit_cost',r.amount/nullif(r.base_quantity,0)) snapshot
   from public.purchase_receipts r
   left join public.business_partners s on s.company_id=r.company_id and s.id=r.supplier_id
   left join public.presentations p on p.company_id=r.company_id and p.id=r.presentation_id
   left join public.units u on u.company_id=r.company_id and u.id=r.unit_id
   where a.kind='material' and r.company_id=p_company and r.material_id=a.id and r.cancelled_at is null
   order by r.received_on desc,r.created_at desc,r.id desc limit 1
  ) r on true
  left join lateral (
   select jsonb_agg(jsonb_build_object('id',p.id,'presentation',p.name,'supplier',s.name,'supplier_id',s.id,
    'quantity',p.quantity,'unit',u.symbol,'base_quantity',p.quantity*u.base_factor/base.base_factor,
    'amount',h.amount,'currency',h.currency,'date',h.effective_on,'url',p.product_url,
    'unit_cost',h.amount/(p.quantity*u.base_factor/base.base_factor))) offers
   from public.presentations p
   join public.business_partners s on s.company_id=p.company_id and s.id=p.supplier_id and s.active and s.partner_type='supplier'
   join public.units u on u.company_id=p.company_id and u.id=p.unit_id and u.active
   join public.units base on base.company_id=p.company_id and base.id=a.unit_id and base.dimension=u.dimension
   left join lateral (
    select h.amount,h.currency,h.effective_on from public.price_history h
    where h.company_id=p.company_id and h.presentation_id=p.id and (h.effective_on<=current_date or h.effective_on is null)
    order by h.effective_on desc nulls last,h.created_at desc,h.id desc limit 1
   ) h on true
   where a.kind='material' and p.company_id=p_company and p.raw_material_id=a.id and p.active and p.quantity>0
  ) q on true
 ),'[]'::jsonb));
end $$;
revoke all on function public.supply_planning(uuid) from public,anon;
grant execute on function public.supply_planning(uuid) to authenticated;
