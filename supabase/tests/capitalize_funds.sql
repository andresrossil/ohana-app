begin;
insert into auth.users(id,email) values ('cab00000-0000-0000-0000-000000000001','capitalization-test@example.invalid');
insert into public.companies(id,name) values
  ('cab00000-0000-0000-0000-000000000002','Fondos QA'),
  ('cab00000-0000-0000-0000-000000000003','Otra empresa QA');
insert into public.company_members(company_id,user_id,role)
values ('cab00000-0000-0000-0000-000000000002','cab00000-0000-0000-0000-000000000001','admin');
insert into public.fund_movements(company_id,fund_key,fund_name,kind,currency,amount,occurred_on,description,operation_id)
select company,key,key,'sale','GTQ',100,current_date,'Fixture',gen_random_uuid()
from (values
  ('cab00000-0000-0000-0000-000000000002'::uuid,'materials'),
  ('cab00000-0000-0000-0000-000000000002'::uuid,'packaging'),
  ('cab00000-0000-0000-0000-000000000003'::uuid,'advertising')
) seed(company,key);

set local role authenticated;
select set_config('request.jwt.claim.sub','cab00000-0000-0000-0000-000000000001',true);
do $$
declare
  c uuid := 'cab00000-0000-0000-0000-000000000002';
  other uuid := 'cab00000-0000-0000-0000-000000000003';
  request_id uuid := gen_random_uuid();
  payload jsonb := '{"date":"2026-11-30","description":"QA","lines":[{"fund_key":"materials","currency":"GTQ","amount":"25.50"}]}';
  second jsonb := '[{"fund_key":"packaging","currency":"GTQ","amount":"10.00"}]';
begin
  perform public.capitalize_funds(c,request_id,payload);
  perform public.capitalize_funds(c,request_id,payload);
  if (select balance from public.fund_balances where company_id=c and fund_key='materials')<>125.50 then
    raise exception 'Incorrect single capitalization or duplicate posting';
  end if;

  perform public.capitalize_funds(c,gen_random_uuid(),jsonb_set(payload,'{lines}',(payload->'lines')||second));
  if (select sum(balance) from public.fund_balances where company_id=c)<>261.00 or
     (select sum(sales) from public.fund_balances where company_id=c)<>200 then
    raise exception 'Capitalization affected sales or was not included in balances';
  end if;
  if (select count(*) from public.fund_movements where company_id=c and kind='capitalization' and
      order_id is null and created_by=auth.uid() and occurred_on='2026-11-30' and description='QA')<>3 then
    raise exception 'Missing capitalization history';
  end if;

  begin
    perform public.capitalize_funds(other,gen_random_uuid(),payload);
    raise exception 'Company authorization bypass';
  exception when insufficient_privilege then null;
  end;

  foreach second in array array[
    '[{"fund_key":"advertising","currency":"GTQ","amount":"10"}]'::jsonb,
    '[{"fund_key":"packaging","currency":"GTQ","amount":"0"}]'::jsonb,
    '[{"fund_key":"packaging","currency":"GTQ","amount":"-1"}]'::jsonb
  ] loop
    begin
      perform public.capitalize_funds(c,gen_random_uuid(),jsonb_set(payload,'{lines}',(payload->'lines')||second));
      raise exception 'Invalid line accepted';
    exception when raise_exception then
      if sqlerrm='Invalid line accepted' then raise; end if;
    end;
  end loop;
  if (select sum(balance) from public.fund_balances where company_id=c)<>261.00 then
    raise exception 'Invalid capitalization partially posted';
  end if;

  perform public.record_fund_movement(c,gen_random_uuid(),
    '{"date":"2026-11-30","description":"QA Transfer","origin":"materials","destination":"packaging","amount":"15","currency":"GTQ"}');
  if (select balance from public.fund_balances where company_id=c and fund_key='packaging')<>125 then
    raise exception 'Transfer regression';
  end if;
  perform public.withdraw_all_funds(c,gen_random_uuid(),jsonb_build_object('description','QA retiro','balances',
    (select jsonb_object_agg(currency||'/'||fund_key,balance) from public.fund_balances where company_id=c and balance>0)));
  if exists(select 1 from public.fund_balances where company_id=c and balance<>0) then
    raise exception 'Withdrawal regression';
  end if;
end $$;
select 'PASS: capitalization, idempotency, attribution, isolation, rollback, transfer and withdrawal' as result;
rollback;
