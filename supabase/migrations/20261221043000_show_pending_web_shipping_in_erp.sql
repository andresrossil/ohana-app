do $migration$
declare
  original text := pg_get_functiondef('access_private.sales_worklist(uuid,text,jsonb)'::regprocedure);
  updated text;
begin
  updated := replace(original, 'o.commercial_order_source,o.created_at', 'o.commercial_order_source,o.web_shipping_pending,o.created_at');
  if updated = original then raise exception 'No se pudo proyectar el envio pendiente en Ventas'; end if;
  execute updated;
end
$migration$;
