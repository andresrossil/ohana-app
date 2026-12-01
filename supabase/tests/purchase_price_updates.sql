begin;
insert into auth.users(id,email,email_confirmed_at)
values('f1f10000-0000-0000-0000-000000000001','purchase-price-qa@example.invalid',now());
insert into public.companies(id,name,currency) values('f1f10000-0000-0000-0000-000000000002','QA precios y planificación','GTQ');
insert into public.company_members(company_id,user_id,role)
values('f1f10000-0000-0000-0000-000000000002','f1f10000-0000-0000-0000-000000000001','admin');
insert into public.units(id,company_id,name,symbol,dimension,base_factor)
values('f1f10000-0000-0000-0000-000000000003','f1f10000-0000-0000-0000-000000000002','Gramo QA','gqa','mass',1);
insert into public.purchase_funds(company_id,id,fund_key,fund_name,currency)
values('f1f10000-0000-0000-0000-000000000002','f1f10000-0000-0000-0000-000000000004','materials','Materia prima','GTQ');
update public.material_types set purchase_fund_id='f1f10000-0000-0000-0000-000000000004'
where company_id='f1f10000-0000-0000-0000-000000000002' and key='Materia prima';
insert into public.raw_materials(id,company_id,name,unit_id,classification,sku)
values('f1f10000-0000-0000-0000-000000000005','f1f10000-0000-0000-0000-000000000002',
  'Aceite QA','f1f10000-0000-0000-0000-000000000003','Materia prima','M0001');
insert into public.fund_movements(company_id,fund_key,fund_name,kind,currency,amount,occurred_on,description,operation_id)
values('f1f10000-0000-0000-0000-000000000002','materials','Materia prima','capitalization','GTQ',500,current_date,'Capital QA',gen_random_uuid());
set local role authenticated;
select set_config('request.jwt.claim.sub','f1f10000-0000-0000-0000-000000000001',true);
do $$
declare
  c uuid := 'f1f10000-0000-0000-0000-000000000002';
  u uuid := 'f1f10000-0000-0000-0000-000000000003';
  m uuid := 'f1f10000-0000-0000-0000-000000000005';
  s uuid; s2 uuid; p uuid; result jsonb; payload jsonb; plan jsonb; docs jsonb;
  k uuid := gen_random_uuid();
begin
  s:=(public.partners(c,'save','{"name":"Proveedor prueba 1","type":"supplier","is_supplier":true,"addresses":[]}') ->>'id')::uuid;
  s2:=(public.partners(c,'save','{"name":"Proveedor prueba 2","type":"supplier","is_supplier":true,"addresses":[]}') ->>'id')::uuid;
  payload:=jsonb_build_object('material',m,'supplier',s,'unit',u,'name','Bolsa 10 g','quantity',10,
    'price',25,'currency','GTQ','origin','quotation');
  p:=public.update_purchase_price(c,payload);
  if p is distinct from public.update_purchase_price(c,payload) then raise exception 'Presentación duplicada'; end if;
  if (select count(*) from public.price_history where company_id=c)<>1 then raise exception 'Cotización duplicada'; end if;
  perform public.update_purchase_price(c,payload||jsonb_build_object('supplier',s2,'price',30));
  if (select count(*) from public.presentations where company_id=c)<>2 then raise exception 'Se perdió la relación anterior'; end if;
  begin
    perform public.update_purchase_price(gen_random_uuid(),payload);
    raise exception 'Escritura entre empresas permitida';
  exception when insufficient_privilege then null; end;
  if exists(select 1 from public.inventory_balances where company_id=c and on_hand<>0) or
      (select balance from public.fund_balances where company_id=c) is distinct from 500 then
    raise exception 'La cotización afectó inventario o fondos';
  end if;
  plan:=public.operations(c,'purchase_plan_save',gen_random_uuid(),jsonb_build_object('lines',jsonb_build_array(
    jsonb_build_object('material_id',m,'supplier_id',s,'presentation_id',p,'unit_id',u,'quantity',20,'unit_price',4,'discount',10,'currency','GTQ'),
    jsonb_build_object('material_id',m,'supplier_id',s2,'unit_id',u,'quantity',10,'unit_price',3,'discount',0,'currency','GTQ'))));
  payload:=jsonb_build_object('ids',plan->'ids');
  docs:=public.generate_planned_purchases(c,k,payload);
  if jsonb_array_length(docs)<>2 or docs is distinct from public.generate_planned_purchases(c,k,payload) then
    raise exception 'Borradores por proveedor no son idempotentes';
  end if;
  if exists(select 1 from public.inventory_balances where company_id=c and on_hand<>0) or
      (select balance from public.fund_balances where company_id=c) is distinct from 500 then
    raise exception 'Generar borradores afectó inventario o fondos';
  end if;
  select value into strict result from jsonb_array_elements(public.manage_purchase(c,'list')) where value->>'supplier_id'=s::text;
  perform public.manage_purchase(c,'receive',gen_random_uuid(),jsonb_build_object('id',result->'id','revision',result->'revision'));
  if (select balance from public.fund_balances where company_id=c) is distinct from 430 or
      (select on_hand from public.inventory_balances where company_id=c and item_id=m) is distinct from 20 then
    raise exception 'La recepción no coincide con el inventario y fondos esperados';
  end if;
  if not exists(select 1 from jsonb_array_elements(public.purchase_price_history(c,m)) h
    where h->>'origin'='receipt' and (h->>'unit_price')::numeric=3.5 and (h->>'amount')::numeric=35
    and h->>'actor'=auth.uid()::text) then raise exception 'El historial no refleja el precio pagado'; end if;
  if not exists(select 1 from public.price_history where company_id=c and presentation_id=p and price_origin='receipt' and amount=35)
    then raise exception 'El precio vigente no se actualizó'; end if;
  result:=public.manage_purchase(c,'save',gen_random_uuid(),jsonb_build_object('purchase',jsonb_build_object(
    'supplier',s,'date',current_date,'currency','GTQ','lines',jsonb_build_array(jsonb_build_object(
      'material',m,'presentation',p,'unit',u,'quantity',10,'unit_price',6,'exceptional_price',true)))));
  perform public.manage_purchase(c,'receive',gen_random_uuid(),jsonb_build_object('id',result->'id','revision',result->'revision'));
  if (select count(*) from public.price_history where company_id=c and presentation_id=p)<>2 or
    not exists(select 1 from jsonb_array_elements(public.purchase_price_history(c,m)) h
      where h->>'origin'='receipt' and (h->>'unit_price')::numeric=6) then
    raise exception 'El precio excepcional debe aparecer solo en el historial';
  end if;
end $$;
rollback;
