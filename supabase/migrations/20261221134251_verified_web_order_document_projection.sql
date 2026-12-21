create function public.web_order_document_v1(p_company uuid, p_number text, p_guest_receipt uuid default null)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'order', jsonb_build_object(
      'commercial_order_number', s.commercial_order_number,
      'commercial_order_source', s.commercial_order_source,
      'fulfillment_stage', s.fulfillment_stage, 'status', s.status,
      'created_at', s.created_at, 'currency', s.currency, 'payment', s.payment,
      'delivery', s.delivery, 'subtotal', s.subtotal, 'discount', s.discount,
      'web_shipping_pending', s.web_shipping_pending,
      'shipping', case when not s.web_shipping_pending then s.shipping end,
      'total', case when not s.web_shipping_pending then s.total end,
      'customer_snapshot', jsonb_build_object(
        'name', s.customer_snapshot->>'name', 'phone', s.customer_snapshot->>'phone',
        'address', s.customer_snapshot->>'address',
        'web_delivery_date', s.customer_snapshot->>'web_delivery_date'
      )
    ),
    'delivery', jsonb_build_object(
      'kind', d.kind, 'address', d.address, 'department', d.department, 'zone', d.zone,
      'municipality', s.customer_snapshot->>'municipality',
      'instructions', coalesce(nullif(d.notes,''), s.customer_snapshot->>'instructions')
    ),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'description', l.description,
        'quantity', l.quantity, 'unit_price', l.unit_price, 'line_discount', l.line_discount,
        'is_gift', l.is_gift) order by l.id)
      from public.order_lines l where l.company_id=s.company_id and l.order_id=s.id and l.quantity>0
    ), '[]'::jsonb)
  )
  from public.sales_orders s
  left join public.sales_deliveries d on d.company_id=s.company_id and d.order_id=s.id
  where s.company_id=p_company and s.commercial_order_number=p_number and s.commercial_order_source='Web'
    and (
      s.customer_id=access_private.commercial_partner(p_company)
      or (auth.uid() is null and p_guest_receipt is not null and exists (
        select from access_private.operation_requests r where r.company_id=p_company and r.key=p_guest_receipt
          and r.action='web_receive_v1' and r.payload->'actor'='null'::jsonb
          and r.result->>'number'=s.commercial_order_number
      ))
    );
$$;
revoke all on function public.web_order_document_v1(uuid,text,uuid) from public;
grant execute on function public.web_order_document_v1(uuid,text,uuid) to anon,authenticated;
