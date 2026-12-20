alter table public.sales_orders add column commercial_order_number text;
create unique index sales_commercial_order_number_unique
  on public.sales_orders(company_id, commercial_order_number)
  where commercial_order_number is not null;

create or replace function access_private.assign_customer_invoice_number()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  prefix text;
  seq bigint;
  candidate text;
begin
  if tg_op = 'UPDATE' then
    if old.invoice_number is not null then
      if new.customer_id is distinct from old.customer_id
        or new.invoice_number is distinct from old.invoice_number
        or new.customer_sequence is distinct from old.customer_sequence
        or new.commercial_order_number is distinct from old.commercial_order_number then
        raise exception 'Un documento numerado conserva su cliente y n�mero';
      end if;
      return new;
    end if;
    if old.commercial_order_number is not null and (
      new.customer_id is distinct from old.customer_id
      or new.commercial_order_number is distinct from old.commercial_order_number
      or new.customer_sequence is distinct from old.customer_sequence
    ) then
      raise exception 'Un pedido numerado conserva su cliente y n�mero';
    end if;
  end if;

  new.invoice_number := null;
  if tg_op = 'INSERT' then
    new.commercial_order_number := null;
    new.customer_sequence := null;
  end if;
  if new.status <> 'pending' or new.fulfillment_stage not in ('draft','invoiced') then return new; end if;

  perform pg_advisory_xact_lock(hashtextextended('invoice-number:' || new.company_id::text, 0));
  select code into prefix from public.business_partners where company_id = new.company_id and id = new.customer_id;
  if nullif(btrim(prefix), '') is null then
    raise exception 'El cliente necesita un c�digo para numerar el pedido';
  end if;

  if new.commercial_order_number is null then
    select coalesce(max(customer_sequence), 0) + 1 into seq
      from public.sales_orders where company_id = new.company_id and customer_id = new.customer_id;
    loop
      candidate := prefix || '-' || lpad(seq::text, greatest(4, length(seq::text)), '0');
      exit when not exists (
        select 1 from public.sales_orders
        where company_id = new.company_id and
          (commercial_order_number = candidate or (commercial_order_number is null and invoice_number = candidate))
      );
      seq := seq + 1;
    end loop;
    new.customer_sequence := seq;
    new.commercial_order_number := candidate;
  end if;

  if new.fulfillment_stage = 'invoiced' then
    select coalesce(max(substring(invoice_number from '[0-9]+$')::bigint), 0) + 1 into seq
    from public.sales_orders
    where company_id = new.company_id and starts_with(invoice_number, prefix || '-')
      and substring(invoice_number from length(prefix) + 2) ~ '^[0-9]{1,18}$';
    new.invoice_number := prefix || '-' || lpad(seq::text, greatest(4, length(seq::text)), '0');
  end if;
  return new;
end;
$$;

drop trigger sale_customer_invoice_number on public.sales_orders;
create trigger sale_customer_invoice_number before insert or update of
  fulfillment_stage, customer_id, invoice_number, customer_sequence, commercial_order_number
on public.sales_orders for each row execute function access_private.assign_customer_invoice_number();


create or replace function access_private.assign_customer_invoice_number()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  prefix text;
  seq bigint;
  candidate text;
begin
  if tg_op = 'UPDATE' then
    if old.invoice_number is not null then
      if new.customer_id is distinct from old.customer_id
        or new.invoice_number is distinct from old.invoice_number
        or new.customer_sequence is distinct from old.customer_sequence
        or new.commercial_order_number is distinct from old.commercial_order_number then
        raise exception 'Un documento numerado conserva su cliente y n�mero';
      end if;
      return new;
    end if;
    if old.commercial_order_number is not null and (
      new.customer_id is distinct from old.customer_id
      or new.commercial_order_number is distinct from old.commercial_order_number
      or new.customer_sequence is distinct from old.customer_sequence
    ) then
      raise exception 'Un pedido numerado conserva su cliente y n�mero';
    end if;
  end if;

  new.invoice_number := null;
  if tg_op = 'INSERT' or old.commercial_order_number is null then
    new.commercial_order_number := null;
    new.customer_sequence := null;
  end if;
  if new.status <> 'pending' or new.fulfillment_stage not in ('draft','invoiced') then return new; end if;

  perform pg_advisory_xact_lock(hashtextextended('invoice-number:' || new.company_id::text, 0));
  select code into prefix from public.business_partners where company_id = new.company_id and id = new.customer_id;
  if nullif(btrim(prefix), '') is null then
    raise exception 'El cliente necesita un c�digo para numerar el pedido';
  end if;

  if new.commercial_order_number is null then
    select coalesce(max(customer_sequence), 0) + 1 into seq
      from public.sales_orders where company_id = new.company_id and customer_id = new.customer_id;
    loop
      candidate := prefix || '-' || lpad(seq::text, greatest(4, length(seq::text)), '0');
      exit when not exists (
        select 1 from public.sales_orders
        where company_id = new.company_id and
          (commercial_order_number = candidate or (commercial_order_number is null and invoice_number = candidate))
      );
      seq := seq + 1;
    end loop;
    new.customer_sequence := seq;
    new.commercial_order_number := candidate;
  end if;

  if new.fulfillment_stage = 'invoiced' then
    select coalesce(max(substring(invoice_number from '[0-9]+$')::bigint), 0) + 1 into seq
    from public.sales_orders
    where company_id = new.company_id and starts_with(invoice_number, prefix || '-')
      and substring(invoice_number from length(prefix) + 2) ~ '^[0-9]{1,18}$';
    new.invoice_number := prefix || '-' || lpad(seq::text, greatest(4, length(seq::text)), '0');
  end if;
  return new;
end;
$$;


do $migration$
declare
  definition text := pg_get_functiondef('access_private.sales_worklist(uuid,text,jsonb)'::regprocedure);
  updated text;
begin
  updated := replace(definition, 'o.id,o.number,o.invoice_number,o.created_at',
    'o.id,o.number,o.invoice_number,o.commercial_order_number,o.created_at');
  if updated = definition then raise exception 'Falta la proyecci�n de cabeceras de Ventas'; end if;
  definition := updated;
  updated := replace(definition, '''invoice_number'',o.invoice_number,''customer_id''',
    '''invoice_number'',o.invoice_number,''commercial_order_number'',o.commercial_order_number,''customer_id''');
  if updated = definition then raise exception 'Falta la proyecci�n de Preparaci�n'; end if;
  execute updated;
end
$migration$;


alter table public.sales_orders
  add column commercial_order_source text not null default 'Sistema'
  check (commercial_order_source in ('Sistema','Web'));

-- Existing draft references were issued as order identifiers.
alter table public.sales_orders disable trigger sale_customer_invoice_number;
update public.sales_orders
set commercial_order_number = invoice_number, invoice_number = null
where fulfillment_stage = 'draft' and invoice_number is not null
  and commercial_order_number is null;
update public.sales_orders o set commercial_order_source = 'Web'
where exists (
  select 1 from access_private.operation_requests r
  where r.company_id = o.company_id and r.action = 'checkout' and r.result->>'id' = o.id::text
);
alter table public.sales_orders enable trigger sale_customer_invoice_number;

create function access_private.keep_commercial_order_source()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.commercial_order_source is distinct from old.commercial_order_source then
    raise check_violation using message = 'El origen del pedido se conserva durante todo el flujo';
  end if;
  return new;
end;
$$;

create trigger keep_commercial_order_source before update of commercial_order_source
on public.sales_orders for each row execute function access_private.keep_commercial_order_source();

do $migration$
declare
  original text;
  updated text;
begin
  original := pg_get_functiondef('access_private.place_order(uuid,uuid,jsonb,boolean)'::regprocedure);
  updated := replace(original, 'price_list_id,fulfillment_stage) values', 'price_list_id,fulfillment_stage,commercial_order_source) values');
  updated := replace(updated, 'else ''invoiced'' end) returning id into oid', 'else ''invoiced'' end,case when staff then ''Sistema'' else ''Web'' end) returning id into oid');
  if updated = original or position('end,case when staff then ''Sistema'' else ''Web'' end) returning' in updated)=0
  then raise exception 'No se pudo conservar el origen en el alta de pedidos'; end if;
  execute updated;

  original := pg_get_functiondef('access_private.sales_worklist(uuid,text,jsonb)'::regprocedure);
  updated := replace(original, 'o.invoice_number,o.commercial_order_number,o.created_at',
    'o.invoice_number,o.commercial_order_number,o.commercial_order_source,o.created_at');
  updated := replace(updated, '''commercial_order_number'',o.commercial_order_number,''customer_id''',
    '''commercial_order_number'',o.commercial_order_number,''commercial_order_source'',o.commercial_order_source,''customer_id''');
  if updated = original or position('o.commercial_order_number,o.commercial_order_source,o.created_at' in updated)=0
  then raise exception 'No se pudo proyectar el origen en Ventas y Preparación'; end if;
  execute updated;

  original := pg_get_functiondef('access_private.courier_pending(uuid,uuid)'::regprocedure);
  updated := replace(original, 'o.invoice_number,access_private.delivery_payment_summary',
    'o.invoice_number,o.commercial_order_number,o.commercial_order_source,access_private.delivery_payment_summary');
  if updated = original then raise exception 'No se pudo proyectar la numeración de Liquidación'; end if;
  execute updated;
end
$migration$;
