-- Add the monthly projection to the existing permission-checked dashboard snapshot.
do $migration$
declare
  definition text := pg_get_functiondef('public.company_dashboard(uuid)'::regprocedure);
  marker text := $match$        'invoices', count(*) filter (where current_month and fulfillment_stage<>'draft'),$match$;
begin
  if strpos(definition, marker) = 0 then
    raise exception 'No se encontraron los indicadores mensuales de ventas';
  end if;
  definition := replace(definition, marker, marker || $sql$
        'sales_month_from', month_start::date,
        'sales_month_to', (month_start + interval '1 month' - interval '1 day')::date,
        'sales_pending_count', count(*) filter (where current_month and in_month_end and fulfillment_stage='draft' and status='pending'),
        'sales_pending_total', coalesce(sum(total) filter (where current_month and in_month_end and fulfillment_stage='draft' and status='pending'),0),$sql$
  );
  marker := $match$o.created_at >= month_start at time zone 'America/Guatemala' as current_month$match$;
  if strpos(definition, marker) = 0 then
    raise exception 'No se encontró el límite mensual de ventas';
  end if;
  execute replace(definition, marker, marker || $sql$,
          o.created_at < (month_start + interval '1 month') at time zone 'America/Guatemala' as in_month_end$sql$
  );

  -- The drill-down narrows results only when launched from the monthly report.
  definition := pg_get_functiondef('access_private.sales_worklist(uuid,text,jsonb)'::regprocedure);
  marker := 'and (selected_customer is null or o.customer_id=selected_customer)';
  if strpos(definition, marker) = 0 then
    raise exception 'No se encontró el listado de ventas';
  end if;
  execute replace(definition, marker, marker || $sql$
        and (nullif(filters->>'report_currency','') is null
          or (o.currency=filters->>'report_currency'
            and (selected_status is distinct from 'draft' or o.status='pending')))$sql$
  );
end $migration$;
