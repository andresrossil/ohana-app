-- Pending drafts read current descriptive master data. The existing JSON snapshots
-- are frozen at confirmation/cancellation; no tables, columns, prices, or totals change.
do $migration$
declare
  fulfillment_sql text := pg_get_functiondef('access_private.sales_fulfillment(uuid,text,uuid,jsonb)'::regprocedure);
  worklist_sql text := pg_get_functiondef('access_private.sales_worklist(uuid,text,jsonb)'::regprocedure);
  sales_sql text := pg_get_functiondef('access_private.sales(uuid,text,uuid,jsonb)'::regprocedure);
  marker text;
begin
  marker := $old$if (data->>'expected_revision')::integer is distinct from so.revision then$old$;
  if strpos(fulfillment_sql, marker)=0 then raise exception 'No se encontró la revisión del pedido pendiente'; end if;
  marker := $old$raise exception 'La factura cambió. Actualiza el listado antes de confirmar';
  end if;$old$;
  if strpos(fulfillment_sql, marker)=0 then raise exception 'No se encontró la validación previa a confirmar el pedido'; end if;
  fulfillment_sql := replace(fulfillment_sql, marker, $new$raise exception 'La factura cambió. Actualiza el listado antes de confirmar';
  end if;
  update public.sales_orders set customer_snapshot=customer_snapshot||jsonb_build_object(
    'name',coalesce((select bp.name from public.business_partners bp where bp.company_id=c and bp.id=so.customer_id),so.customer_snapshot->>'name'),
    'phone',coalesce((select bp.phone from public.business_partners bp where bp.company_id=c and bp.id=so.customer_id),so.customer_snapshot->>'phone'),
    'address',case when d.address_id is null then coalesce((select bp.address from public.business_partners bp where bp.company_id=c and bp.id=so.customer_id),so.customer_snapshot->>'address')
      else coalesce((select pa.address from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id),so.customer_snapshot->>'address') end,
    '_delivery_address_snapshot',case when d.address_id is not null then coalesce(
      (select jsonb_build_object('id',pa.id,'label',pa.label,'address',pa.address,'zone',pa.zone,'department',pa.department,'instructions',pa.instructions)
        from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id),
      so.customer_snapshot->'_delivery_address_snapshot',
      jsonb_build_object('id',d.address_id,'label',d.address_label,'address',d.address,'zone',d.zone,'department',d.department,'instructions',''))
      else so.customer_snapshot->'_delivery_address_snapshot' end,
    '_document_brand',(select jsonb_build_object('name',co.name,'logo_path',cs.details->>'document_logo_path')
      from public.companies co left join public.company_settings cs on cs.company_id=co.id where co.id=c))
  where company_id=c and id=so.id;
  update public.sales_deliveries sd set address=pa.address,address_label=pa.label,zone=pa.zone,department=pa.department,updated_at=now()
    from public.partner_addresses pa where sd.company_id=c and sd.order_id=so.id and sd.address_id=d.address_id
      and pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id;
  update public.order_lines ol set description=p.name||' · '||v.name
    from public.product_variants v join public.products p on p.company_id=v.company_id and p.id=v.product_id
    where ol.company_id=c and ol.order_id=so.id and ol.quantity>0 and v.company_id=c and v.id=ol.variant_id;$new$);
  execute fulfillment_sql;

  marker := $old$jsonb_build_object('name',o.customer_snapshot->>'name') as customer_snapshot$old$;
  if strpos(worklist_sql, marker)=0 then raise exception 'No se encontró el nombre del cliente en la lista de ventas'; end if;
  worklist_sql := replace(worklist_sql, marker, $new$jsonb_build_object('name',case
          when o.status='pending' and o.fulfillment_stage='draft' then coalesce(
            (select bp.name from public.business_partners bp where bp.company_id=c and bp.id=o.customer_id),o.customer_snapshot->>'name')
          else o.customer_snapshot->>'name' end) as customer_snapshot$new$);
  execute worklist_sql;

  marker := $old$end loop;update public.sales_orders set status='cancelled',refund_pending=paid_at is not null where company_id=c and id=o.id;end if;$old$;
  if strpos(sales_sql, marker)=0 then raise exception 'No se encontró la cancelación del pedido'; end if;
  sales_sql := replace(sales_sql, marker, $new$end loop;
   if o.fulfillment_stage='draft' then
    update public.sales_orders set customer_snapshot=customer_snapshot||jsonb_build_object(
      'name',coalesce((select bp.name from public.business_partners bp where bp.company_id=c and bp.id=o.customer_id),o.customer_snapshot->>'name'),
      'phone',coalesce((select bp.phone from public.business_partners bp where bp.company_id=c and bp.id=o.customer_id),o.customer_snapshot->>'phone'),
      'address',case when exists(select 1 from public.sales_deliveries sd where sd.company_id=c and sd.order_id=o.id and sd.address_id is not null) then coalesce(
        (select pa.address from public.sales_deliveries sd join public.partner_addresses pa on pa.company_id=sd.company_id and pa.partner_id=o.customer_id and pa.id=sd.address_id where sd.company_id=c and sd.order_id=o.id),o.customer_snapshot->>'address')
        else coalesce((select bp.address from public.business_partners bp where bp.company_id=c and bp.id=o.customer_id),o.customer_snapshot->>'address') end,
      '_delivery_address_snapshot',(select jsonb_build_object('id',pa.id,'label',pa.label,'address',pa.address,'zone',pa.zone,'department',pa.department,'instructions',pa.instructions)
        from public.sales_deliveries sd join public.partner_addresses pa on pa.company_id=sd.company_id and pa.partner_id=o.customer_id and pa.id=sd.address_id
        where sd.company_id=c and sd.order_id=o.id),
      '_document_brand',(select jsonb_build_object('name',co.name,'logo_path',cs.details->>'document_logo_path')
        from public.companies co left join public.company_settings cs on cs.company_id=co.id where co.id=c))
    where company_id=c and id=o.id;
    update public.sales_deliveries sd set address=pa.address,address_label=pa.label,zone=pa.zone,department=pa.department,updated_at=now()
      from public.partner_addresses pa where sd.company_id=c and sd.order_id=o.id and sd.address_id=pa.id
        and pa.company_id=c and pa.partner_id=o.customer_id;
    update public.order_lines ol set description=p.name||' · '||v.name
      from public.product_variants v join public.products p on p.company_id=v.company_id and p.id=v.product_id
      where ol.company_id=c and ol.order_id=o.id and ol.quantity>0 and v.company_id=c and v.id=ol.variant_id;
   end if;
   update public.sales_orders set status='cancelled',refund_pending=paid_at is not null where company_id=c and id=o.id;
  end if;$new$);
  execute sales_sql;
end
$migration$;

-- Historical invoices use the brand captured at confirmation when available.
do $migration$
declare
  definition text := pg_get_functiondef('access_private.sales_fulfillment(uuid,text,uuid,jsonb)'::regprocedure);
  marker text;
begin
  marker := $old$'order',to_jsonb(so),$old$;
  if strpos(definition,marker)=0 then raise exception 'No se encontró el detalle de los datos maestros del pedido'; end if;
  definition := replace(definition, marker, $new$'order',case when so.status='pending' and so.fulfillment_stage='draft' then
      to_jsonb(so)||jsonb_build_object('customer_snapshot',so.customer_snapshot||jsonb_build_object(
        'name',coalesce((select bp.name from public.business_partners bp where bp.company_id=c and bp.id=so.customer_id),so.customer_snapshot->>'name'),
        'phone',coalesce((select bp.phone from public.business_partners bp where bp.company_id=c and bp.id=so.customer_id),so.customer_snapshot->>'phone'),
        'address',case when d.address_id is null then coalesce((select bp.address from public.business_partners bp where bp.company_id=c and bp.id=so.customer_id),so.customer_snapshot->>'address') else so.customer_snapshot->>'address' end))
      else to_jsonb(so) end,$new$);
  marker := $old$'delivery',to_jsonb(d),$old$;
  if strpos(definition,marker)=0 then raise exception 'No se encontró la dirección de entrega del pedido'; end if;
  definition := replace(definition, marker, $new$'delivery',case when so.status='pending' and so.fulfillment_stage='draft' and d.address_id is not null then
      to_jsonb(d)||jsonb_build_object(
        'address',coalesce((select pa.address from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id),d.address),
        'address_label',coalesce((select pa.label from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id),d.address_label),
        'zone',coalesce((select pa.zone from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id),d.zone),
        'department',coalesce((select pa.department from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id),d.department),
        'current_address_instructions',(select pa.instructions from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id))
      else to_jsonb(d) end,
    'master_data_warning',case when so.status='pending' and so.fulfillment_stage='draft' and d.address_id is not null
      and not exists(select 1 from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id)
      then 'La dirección vinculada ya no está en la ficha. Se muestra la dirección guardada en el pedido.' else '' end,$new$);
  marker := $old$'lines',coalesce((select jsonb_agg(to_jsonb(l) order by l.id) from public.order_lines l where l.company_id=c and l.order_id=so.id and l.quantity>0),'[]')$old$;
  if strpos(definition,marker)=0 then raise exception 'No se encontró el detalle de las líneas del pedido'; end if;
  definition := replace(definition, marker, $new$'lines',coalesce((select jsonb_agg(to_jsonb(l)||case
      when so.status='pending' and so.fulfillment_stage='draft' and p.id is not null then jsonb_build_object('current_product_name',p.name)
      else '{}'::jsonb end order by l.id)
      from public.order_lines l left join public.product_variants v on v.company_id=l.company_id and v.id=l.variant_id
      left join public.products p on p.company_id=v.company_id and p.id=v.product_id
      where l.company_id=c and l.order_id=so.id and l.quantity>0),'[]')$new$);
  marker := $old$'document_brand',(select jsonb_build_object('name',co.name,'logo_path',cs.details->>'document_logo_path')$old$;
  if strpos(definition,marker)=0 then raise exception 'No se encontró la marca del documento de venta'; end if;
  definition := replace(definition, marker, $new$'document_brand',coalesce(so.customer_snapshot->'_document_brand',(select jsonb_build_object('name',co.name,'logo_path',cs.details->>'document_logo_path')$new$);
  marker := $old$where co.id=c),
    'commercial_info'$old$;
  if strpos(definition,marker)=0 then raise exception 'No se encontró el cierre de la consulta de marca'; end if;
  definition := replace(definition,marker,$new$where co.id=c)),
    'commercial_info'$new$);
  execute definition;
end
$migration$;
notify pgrst,'reload schema';
