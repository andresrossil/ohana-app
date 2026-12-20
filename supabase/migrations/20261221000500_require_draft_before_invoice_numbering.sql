do $migration$
declare
  original text;
  updated text;
begin
  original := pg_get_functiondef('access_private.place_order(uuid,uuid,jsonb,boolean)'::regprocedure);
  updated := replace(original, 'is_draft boolean:=not staff or coalesce((data->>''draft'')::boolean,false)', 'is_draft constant boolean:=true');
  if updated = original then raise exception 'No se pudo exigir la creacion de un pedido antes de facturar'; end if;
  execute updated;

  original := pg_get_functiondef('access_private.assign_customer_invoice_number()'::regprocedure);
  updated := replace(original, '  new.invoice_number := null;', $guard$  if tg_op = 'INSERT' and new.fulfillment_stage = 'invoiced' then
    raise check_violation using message = 'Crea y confirma el pedido antes de facturar';
  end if;

  new.invoice_number := null;$guard$);
  if updated = original then raise exception 'No se pudo bloquear el alta directa de facturas'; end if;
  original := updated;
  updated := replace(original, $old$if new.fulfillment_stage = 'invoiced' then$old$,
    $new$if tg_op = 'UPDATE' and old.fulfillment_stage = 'draft' and new.fulfillment_stage = 'invoiced' then$new$);
  if updated = original then raise exception 'No se pudo limitar el correlativo a la conversion del pedido'; end if;
  execute updated;
end
$migration$;
