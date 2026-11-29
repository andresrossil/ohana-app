begin;
insert into auth.users(id,email,email_confirmed_at)
values('15000000-0000-0000-0000-000000000001','shortages-test@example.invalid',now());
insert into public.corporations(id,name)
values('25000000-0000-0000-0000-000000000001','Fixture'),('25000000-0000-0000-0000-000000000002','Other');
insert into public.corporation_members(corporation_id,user_id)
values('25000000-0000-0000-0000-000000000001','15000000-0000-0000-0000-000000000001');
insert into public.companies(id,name,corporation_id)
values('35000000-0000-0000-0000-000000000001','Fixture','25000000-0000-0000-0000-000000000001'),
('35000000-0000-0000-0000-000000000002','Other','25000000-0000-0000-0000-000000000002');
insert into public.products(id,company_id,name,sku)
values('45000000-0000-0000-0000-000000000001','35000000-0000-0000-0000-000000000001','Test product','P0001');
-- Seed synthetic curing snapshots in the disposable database only.
alter table public.production_batches disable trigger batch_trace_guard;
select set_config('request.jwt.claim.sub','15000000-0000-0000-0000-000000000001',true);
do $$
declare c uuid:='35000000-0000-0000-0000-000000000001'; p uuid:='45000000-0000-0000-0000-000000000001';
  a uuid; b uuid; first_id uuid; second_id uuid; reserved_id uuid; report jsonb; payload jsonb; info text; rev int; movements bigint; batch uuid; formula uuid;
begin
  a:=(public.operations(c,'variant_save',gen_random_uuid(),jsonb_build_object('product',p,'name','Small'))->>'id')::uuid;
  b:=(public.operations(c,'variant_save',gen_random_uuid(),jsonb_build_object('product',p,'name','Large'))->>'id')::uuid;
  perform access_private.post_stock(c,'variant',a,5,0,0,'test_fixture',gen_random_uuid(),5,'Synthetic stock');
  payload:='{"draft":true,"customer":{"name":"Synthetic Customer","phone":"+50255551234"},"payment":"cash","delivery":"pickup","delivery_info":{"kind":"pickup"}}';
  reserved_id:=(public.sales(c,'create',gen_random_uuid(),payload||jsonb_build_object('items',
    jsonb_build_array(jsonb_build_object('variant',a,'quantity',2,'unit_price',20))))->>'id')::uuid;
  select revision into rev from public.sales_orders where id=reserved_id;
  perform public.sales_fulfillment(c,'confirm_customer',gen_random_uuid(),jsonb_build_object('order',reserved_id,'expected_stage','draft','expected_revision',rev));
  first_id:=(public.sales(c,'create',gen_random_uuid(),payload||jsonb_build_object('items',
    jsonb_build_array(jsonb_build_object('variant',a,'quantity',5,'unit_price',20),
      jsonb_build_object('variant',b,'quantity',2,'unit_price',20))))->>'id')::uuid;
  second_id:=(public.sales(c,'create',gen_random_uuid(),payload||jsonb_build_object('items',
    jsonb_build_array(jsonb_build_object('variant',a,'quantity',4,'unit_price',20))))->>'id')::uuid;
  select count(*) into movements from public.inventory_movements where company_id=c;
  report:=public.pending_order_shortages(c);
  if jsonb_array_length(report)<>2 or not exists(select 1 from jsonb_array_elements(report) r
    where r->>'variant_id'=a::text and (r->>'demand')::numeric=9 and (r->>'available')::numeric=3
      and (r->>'projected')::numeric=-6 and jsonb_array_length(r->'orders')=2) then raise exception 'Consolidación incorrecta %',report;end if;
  select revision into rev from public.sales_orders where id=first_id;
  begin
    perform public.sales_fulfillment(c,'confirm_customer',gen_random_uuid(),jsonb_build_object('order',first_id,'expected_stage','draft','expected_revision',rev));
    raise exception 'Se confirmó con faltantes';
  exception when others then
    if sqlerrm not like 'El pedido sigue en borrador%' then raise;end if;
    get stacked diagnostics info=pg_exception_detail;
    if jsonb_array_length(info::jsonb) is distinct from 2 then raise exception 'Falta detalle del aviso';end if;
  end;
  if (select count(*) from public.inventory_movements where company_id=c)<>movements then raise exception 'Se generaron movimientos';end if;
  perform public.sales(c,'cancel',gen_random_uuid(),jsonb_build_object('order',second_id,'reason','Cancelación sintética'));
  if (public.pending_order_shortages(c)#>>'{0,shortage}')::numeric<>2 then raise exception 'Demanda cancelada no actualizada';end if;
  perform access_private.post_stock(c,'variant',a,2,0,0,'test_fixture',gen_random_uuid(),5,'Synthetic stock');
  if jsonb_array_length(public.pending_order_shortages(c))<>1 then raise exception 'Sigue visible con inventario suficiente';end if;
  insert into public.formulas(company_id,product_id,name,version,standard_yield,state) values(c,p,'Test recipe',1,10,'current') returning id into formula;
  insert into public.production_batches(company_id,product_id,formula_id,batch_number,planned_quantity,production_date,available_on,currency,state,opening_stock)
    values(c,p,formula,1,7,current_date,current_date,'GTQ','curing',true) returning id into batch;
  if (public.pending_order_shortages(c)#>>'{0,after_curing}')::numeric<>2 then raise exception 'Se asignó curación sin variante';end if;
  update public.production_batches set preliminary_outputs=jsonb_build_array(jsonb_build_object('variant',b,'quantity',1)) where id=batch;
  if (public.pending_order_shortages(c)#>>'{0,theoretical}')::numeric<>1 or
    (public.pending_order_shortages(c)#>>'{0,after_curing}')::numeric<>1 then raise exception 'No se atribuyó curación preliminar';end if;
  update public.production_batches set state='released' where id=batch;
  perform access_private.post_stock(c,'variant',b,2,2,0,'production_output',batch,5,'Synthetic curing');
  if (public.pending_order_shortages(c)#>>'{0,registered}')::numeric<>2 or
    (public.pending_order_shortages(c)#>>'{0,after_curing}')::numeric<>0 then raise exception 'Falta curación registrada';end if;
  perform access_private.post_stock(c,'variant',b,0,-2,0,'release',batch,5,'Synthetic release');
  if public.pending_order_shortages(c)<>'[]'::jsonb then raise exception 'La liberación no cubrió la demanda';end if;
  begin
    perform public.pending_order_shortages('35000000-0000-0000-0000-000000000002');
    raise exception 'Consulta entre empresas permitida';
  exception when insufficient_privilege then null;end;
end $$;
rollback;
