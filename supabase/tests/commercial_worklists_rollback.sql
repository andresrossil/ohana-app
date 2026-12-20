begin;
do $test$
declare c uuid; p uuid; a uuid; customer_code text; n bigint;
begin
 select id into c from public.companies where active order by id limit 1;
 insert into public.business_partners(company_id,partner_type,name) values(c,'customer','QA temporal')
 returning id,code into p,customer_code;
 select coalesce(max(number),0)+1 into n from public.sales_orders where company_id=c;
 insert into public.sales_orders(company_id,number,customer_id,customer_snapshot,currency,subtotal,total,delivery,payment,fulfillment_stage)
 values(c,n,p,'{}','GTQ',10,10,'pickup','cash','draft') returning id into a;
 if not exists (select from jsonb_array_elements(access_private.sales_worklist(c,'invoice_headers',jsonb_build_object('customer',p))->'orders') item
 where item->>'id'=a::text and item->>'commercial_order_number'=customer_code||'-0001' and item->>'invoice_number' is null)
 then raise exception 'Ventas no devolvi� el n�mero comercial del borrador'; end if;
 update public.sales_orders set fulfillment_stage='invoiced',
  fulfillment_history=jsonb_build_array(jsonb_build_object('action','confirm_customer','at',now()))
 where id=a;
 if not exists (select from jsonb_array_elements(access_private.sales_worklist(c,'preparation_list','{}')) item
 where item->>'id'=a::text and item->>'commercial_order_number'=customer_code||'-0001' and item->>'invoice_number'=customer_code||'-0001')
 then raise exception 'Preparaci�n no devolvi� ambos n�meros'; end if;
end $test$;
rollback;
select 'passed' as result;
