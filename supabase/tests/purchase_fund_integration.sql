-- Run against an isolated database with the full OHANA schema.
begin;
insert into auth.users(id,email,email_confirmed_at)
values('6b500000-0000-0000-0000-000000000001','purchase-fund-qa@example.invalid',now());
insert into public.companies(id,name,currency) values('6b500000-0000-0000-0000-000000000002','QA compras y fondos','GTQ');
insert into public.company_members(company_id,user_id,role)
values('6b500000-0000-0000-0000-000000000002','6b500000-0000-0000-0000-000000000001','admin');
insert into public.units(id,company_id,name,symbol,dimension,base_factor)
values('6b500000-0000-0000-0000-000000000003','6b500000-0000-0000-0000-000000000002','Gramo QA','gqa','mass',1);
insert into public.purchase_funds(company_id,id,fund_key,fund_name,currency)
values('6b500000-0000-0000-0000-000000000002','6b500000-0000-0000-0000-000000000004','materials','Materia prima','GTQ');
update public.material_types set purchase_fund_id='6b500000-0000-0000-0000-000000000004'
where company_id='6b500000-0000-0000-0000-000000000002' and key='Materia prima';
insert into public.raw_materials(id,company_id,name,unit_id,classification,sku)
values('6b500000-0000-0000-0000-000000000005','6b500000-0000-0000-0000-000000000002',
  'Aceite QA','6b500000-0000-0000-0000-000000000003','Materia prima','M0001');
insert into public.fund_movements(company_id,fund_key,fund_name,kind,currency,amount,occurred_on,description,operation_id)
values('6b500000-0000-0000-0000-000000000002','materials','Materia prima','capitalization','GTQ',50,current_date,'Capital QA',gen_random_uuid());

set local role authenticated;
select set_config('request.jwt.claim.sub','6b500000-0000-0000-0000-000000000001',true);
do $$
declare
  c uuid := '6b500000-0000-0000-0000-000000000002';
  u uuid := '6b500000-0000-0000-0000-000000000003';
  f uuid := '6b500000-0000-0000-0000-000000000004';
  m uuid := '6b500000-0000-0000-0000-000000000005';
  purchase jsonb; saved jsonb; receipt jsonb; shortage jsonb;
  k uuid := gen_random_uuid();
begin
  begin
    perform public.manage_purchase(gen_random_uuid(),'list');
    raise exception 'Acceso entre empresas permitido';
  exception when insufficient_privilege then null; end;
  begin
    perform public.operations(c,'receive',gen_random_uuid(),'{}');
    raise exception 'Recepción antigua permitida';
  exception when raise_exception then
    if sqlerrm='Recepción antigua permitida' then raise; end if;
  end;
  purchase:=jsonb_build_object('date',current_date,'currency','GTQ','reference','QA-1',
    'lines',jsonb_build_array(jsonb_build_object('material',m,'unit',u,'quantity',2,'unit_price',60,'discount',10)),
    'expenses',jsonb_build_array(jsonb_build_object('fund',f,'concept','Flete','amount',5,'acquisition',true)));
  saved:=public.manage_purchase(c,'save',gen_random_uuid(),jsonb_build_object('purchase',purchase));
  if exists(select 1 from public.inventory_balances where company_id=c and on_hand>0) or
    (select balance from public.fund_balances where company_id=c) is distinct from 50 then
    raise exception 'Guardar el borrador afectó inventario o fondos';
  end if;
  receipt:=jsonb_build_object('id',saved->>'id','revision',0);
  begin
    perform public.manage_purchase(c,'receive',gen_random_uuid(),receipt||'{"lines":[{"quantity":1}]}'::jsonb);
    raise exception 'Recepción parcial permitida';
  exception when raise_exception then
    if sqlerrm='Recepción parcial permitida' then raise; end if;
  end;
  shortage:=public.manage_purchase(c,'receive',gen_random_uuid(),receipt);
  if (shortage->'deficits'->>f::text)::numeric is distinct from 65 then
    raise exception 'Faltante incorrecto';
  end if;
  receipt:=receipt||jsonb_build_object('approved',shortage->'deficits');
  perform public.manage_purchase(c,'receive',k,receipt);
  perform public.manage_purchase(c,'receive',k,receipt);
  if (select on_hand from public.inventory_balances where company_id=c and item_id=m) is distinct from 2 or
    (select balance from public.fund_balances where company_id=c) is distinct from -65 then
    raise exception 'Recepción incompleta o duplicada';
  end if;
  if (select count(*) from public.fund_movements where company_id=c and kind='purchase')<>1 or
     (select count(*) from public.inventory_movements where company_id=c and source_kind='receipt')<>1 or
     (select sum(amount) from public.purchase_receipts where company_id=c)<>115 then
    raise exception 'Kardex, gasto de adquisición o cargo duplicado';
  end if;
  perform public.manage_purchase(c,'cancel',gen_random_uuid(),jsonb_build_object('id',saved->>'id','revision',1,'reason','Anulación de prueba'));
  if (select balance from public.fund_balances where company_id=c) is distinct from 50 or
    exists(select 1 from public.inventory_balances where company_id=c and on_hand<>0) then
    raise exception 'Reversión incompleta';
  end if;
end $$;
rollback;
