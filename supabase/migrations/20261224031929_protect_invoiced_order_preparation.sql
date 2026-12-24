-- A numbered invoice survives the legacy order-reservation deadline.
-- Keep the other expiration filters and the existing inventory posting path.
do $migration$
declare
  definition text;
  patched text;
begin
  definition := pg_get_functiondef('access_private.expire_orders(uuid)'::regprocedure);
  patched := replace(definition,
    $before$and fulfillment_stage='invoiced' and expires_at<=now()$before$,
    $after$and fulfillment_stage='invoiced' and invoice_number is null and expires_at<=now()$after$);
  if patched = definition then
    raise exception 'No se encontró la condición de vencimiento de pedidos';
  end if;
  execute patched;

  -- This operation registers stock movement. Delivery has its own status.
  definition := pg_get_functiondef('access_private.sales(uuid,text,uuid,jsonb)'::regprocedure);
  patched := replace(definition,
    $before$raise exception 'El pedido no puede entregarse'$before$,
    $after$raise exception 'No se puede registrar la salida de inventario del pedido en el estado actual'$after$);
  if patched = definition then
    raise exception 'No se encontró la validación de salida de inventario';
  end if;
  execute patched;
end
$migration$;
