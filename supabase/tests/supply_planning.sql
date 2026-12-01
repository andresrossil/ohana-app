begin;
insert into auth.users(id,email,email_confirmed_at)
values('15000000-0000-0000-0000-000000000001','supply-test@example.invalid',now());
insert into public.corporations(id,name)
values('25000000-0000-0000-0000-000000000001','Fixture'),('25000000-0000-0000-0000-000000000002','Other');
insert into public.corporation_members(corporation_id,user_id)
values('25000000-0000-0000-0000-000000000001','15000000-0000-0000-0000-000000000001');
insert into public.companies(id,name,corporation_id)
values('35000000-0000-0000-0000-000000000001','Fixture','25000000-0000-0000-0000-000000000001'),
('35000000-0000-0000-0000-000000000002','Other','25000000-0000-0000-0000-000000000002');
select set_config('request.jwt.claim.sub','15000000-0000-0000-0000-000000000001',true);
do $$
declare
 c uuid:='35000000-0000-0000-0000-000000000001';
 g uuid; kg uuid; m uuid; s uuid; p uuid;
begin
 insert into public.units(company_id,name,symbol,dimension,base_factor) values(c,'Test gram','tg','mass',1) returning id into g;
 insert into public.units(company_id,name,symbol,dimension,base_factor) values(c,'Test kg','tkg','mass',1000) returning id into kg;
 insert into public.purchase_funds(company_id,fund_key,fund_name,currency)
 values(c,'supply-fixture','Fondo de prueba','GTQ') returning id into p;
 update public.material_types set purchase_fund_id=p where company_id=c and key='Materia prima';
 insert into public.raw_materials(company_id,name,unit_id,minimum_stock,maximum_stock,classification)
 values(c,'Test material',g,40,100,'Materia prima') returning id into m;
 insert into public.business_partners(company_id,name,partner_type) values(c,'Test supplier','supplier') returning id into s;
 insert into public.presentations(company_id,name,raw_material_id,supplier_id,unit_id,quantity)
 values(c,'2 kg',m,s,kg,2) returning id into p;
 insert into public.price_history(company_id,presentation_id,amount,currency,effective_on)
 values(c,p,500,'GTQ',current_date-1),(c,p,400,'GTQ',current_date);
 insert into public.purchase_receipts(company_id,material_id,supplier_id,presentation_id,quantity,unit_id,
    base_quantity,amount,currency,valuation_currency,exchange_rate,received_on)
 values(c,m,s,p,2,kg,2000,500,'GTQ','GTQ',1,current_date-2);
 perform access_private.post_stock(c,'material',m,30,0,10,'test_fixture',gen_random_uuid(),1,'Synthetic');
end $$;
set local role authenticated;
do $$
declare c uuid:='35000000-0000-0000-0000-000000000001'; row jsonb;
begin
 select x into strict row from jsonb_array_elements(public.supply_planning(c)->'articles') x where lower(x->>'name')='test material';
 if (row->>'available')::numeric<>20 or (row->>'reserved')::numeric<>10
  or (row->>'minimum')::numeric<>40 or (row->>'maximum')::numeric<>100 then
  raise exception 'Saldos o parámetros incompatibles: %',row;
 end if;
 if (row#>>'{last,unit_cost}')::numeric is distinct from 0.25
  or (row#>>'{offers,0,unit_cost}')::numeric is distinct from 0.20 then
  raise exception 'La última recepción o conversión es incorrecta: %',row;
 end if;
 begin
  perform public.supply_planning('35000000-0000-0000-0000-000000000002');
  raise exception 'Se expusieron datos de otra empresa';
 exception when insufficient_privilege then null;end;
end $$;
rollback;
