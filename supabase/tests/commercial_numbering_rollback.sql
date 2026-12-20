begin;
do $test$
declare
  c uuid;
  p uuid; a uuid; b uuid; customer_code text;
  seq_start bigint;
begin
  select id into strict c from public.companies where active order by id limit 1;
  insert into public.business_partners(company_id,partner_type,name)
    values(c,'customer','QA numeraci�n temporal') returning id,code into p,customer_code;
  select coalesce(max(number),0) into seq_start from public.sales_orders where company_id=c;
  insert into public.sales_orders(company_id,number,customer_id,customer_snapshot,currency,subtotal,total,delivery,payment,fulfillment_stage)
    values(c,seq_start+1,p,'{}','GTQ',10,10,'pickup','cash','draft') returning id into a;
  insert into public.sales_orders(company_id,number,customer_id,customer_snapshot,currency,subtotal,total,delivery,payment,fulfillment_stage)
    values(c,seq_start+2,p,'{}','GTQ',10,10,'pickup','cash','draft') returning id into b;

  if not exists(select from public.sales_orders where id=a and commercial_order_number=customer_code||'-0001' and invoice_number is null)
    or not exists(select from public.sales_orders where id=b and commercial_order_number=customer_code||'-0002' and invoice_number is null) then
    raise exception 'El borrador no separ� el correlativo del pedido';
  end if;

  update public.sales_orders set fulfillment_stage='invoiced' where id=b;
  if not exists(select from public.sales_orders where id=b and commercial_order_number=customer_code||'-0002' and invoice_number=customer_code||'-0001') then
    raise exception 'La conversi�n no conserv� el n�mero de pedido ni asign� la primera factura';
  end if;
  update public.sales_orders set fulfillment_stage='invoiced' where id=a;
  if not exists(select from public.sales_orders where id=a and commercial_order_number=customer_code||'-0001' and invoice_number=customer_code||'-0002') then
    raise exception 'La segunda factura no respet� el correlativo';
  end if;
end $test$;
rollback;
select 'passed' as result;
