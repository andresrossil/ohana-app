begin;
do $$
declare c uuid; p uuid; o uuid; actor uuid; candidate uuid; n bigint;
begin
  select id into strict c from public.companies where active order by id limit 1;
  insert into public.business_partners(company_id,partner_type,name)
    values(c,'customer','QA shipping fixture') returning id into p;
  select coalesce(max(number),0)+1 into n from public.sales_orders where company_id=c;
  insert into public.sales_orders(company_id,number,customer_id,customer_snapshot,currency,subtotal,total,delivery,payment,fulfillment_stage,commercial_order_source,web_shipping_pending)
    values(c,n,p,'{}','GTQ',50,50,'delivery','cash','draft','Web',true) returning id into o;
  insert into public.sales_deliveries(company_id,order_id,kind,address)
    values(c,o,'own','QA shipping address');
  perform set_config('request.jwt.claims','{}',true);
  begin
    perform public.erp_resolve_web_shipping(c,o,0,15);
    raise exception 'Unauthorized shipping update';
  exception when insufficient_privilege then null;
  end;
  for candidate in select id from auth.users where email_confirmed_at is not null loop
    perform set_config('request.jwt.claims',jsonb_build_object('sub',candidate,'role','authenticated')::text,true);
    if public.company_permission(c,'write','sales') then actor:=candidate; exit; end if;
  end loop;
  assert actor is not null;
  assert exists(select from jsonb_array_elements(access_private.sales_worklist(c,'invoice_headers',jsonb_build_object('customer',p))->'orders') j
    where j->>'id'=o::text and j->>'web_shipping_pending'='true' and j ? 'revision');
  begin
    update public.sales_orders set fulfillment_stage='invoiced' where id=o;
    raise exception 'Pending shipping allowed invoicing';
  exception when check_violation then null;
  end;
  perform public.erp_resolve_web_shipping(c,o,(select revision from public.sales_orders where id=o),15);
  assert exists(select from public.sales_orders where id=o and not web_shipping_pending and total=65 and invoice_number is null);
  assert exists(select from public.sales_deliveries where order_id=o and shipping_charged=15);
  update public.sales_orders set fulfillment_stage='invoiced' where id=o;
  assert exists(select from public.sales_orders where id=o and invoice_number is not null and total=65);
end $$;
rollback;
