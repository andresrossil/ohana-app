do $migration$
declare
  original text;
  updated text;
begin
  original := pg_get_functiondef('access_private.place_order(uuid,uuid,jsonb,boolean)'::regprocedure);
  updated := replace(original, 'is_draft boolean:=staff and coalesce',
    'is_draft boolean:=not staff or coalesce');
  if updated = original then raise exception 'No se pudo establecer el pedido web como borrador'; end if;
  original := updated;
  updated := replace(original, 'and fulfillment_stage<>''draft'' and paid_at is null',
    'and (fulfillment_stage<>''draft'' or commercial_order_source=''Web'') and paid_at is null');
  if updated = original then raise exception 'No se pudo conservar el limite de pedidos web pendientes'; end if;
  original := updated;
  updated := replace(original, '''id'',oid,''number'',num,''subtotal''',
    '''id'',oid,''number'',num,''commercial_order_number'',(select commercial_order_number from public.sales_orders where company_id=c and id=oid),''subtotal''');
  if updated = original then raise exception 'No se pudo devolver el numero comercial del pedido'; end if;
  execute updated;

  original := pg_get_functiondef('public.pending_order_shortages(uuid)'::regprocedure);
  updated := replace(original, 'o.id,o.number,o.created_at',
    'o.id,o.number,o.commercial_order_number,o.invoice_number,o.created_at');
  if updated = original then raise exception 'No se pudo proyectar la numeracion del reporte de faltantes'; end if;
  execute updated;

  original := pg_get_functiondef('access_private.shipping_guide_for_order(uuid,uuid)'::regprocedure);
  updated := replace(original, 'coalesce(so.invoice_number,lpad',
    'coalesce(so.commercial_order_number,so.invoice_number,lpad');
  if updated = original then raise exception 'No se pudo actualizar la numeracion de la guia'; end if;
  execute updated;

  original := pg_get_functiondef('access_private.inventory_context(uuid,text,uuid,text,uuid,timestamptz)'::regprocedure);
  updated := replace(original, 'coalesce(doc->>''invoice_number'',''PED-''',
    'coalesce(doc->>''invoice_number'',doc->>''commercial_order_number'',''PED-''');
  if updated = original then raise exception 'No se pudo proyectar la numeracion en la trazabilidad'; end if;
  execute updated;
end
$migration$;
