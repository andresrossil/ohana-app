-- Execute in a transaction and roll back all synthetic fixtures.
begin;
insert into auth.users(id,email,email_confirmed_at) values
('17603000-0000-0000-0000-000000000001','registration-admin@example.invalid',now()),
('17603000-0000-0000-0000-000000000002','registration-verified@example.invalid',now()),
('17603000-0000-0000-0000-000000000003','registration-unverified@example.invalid',null);
insert into public.companies(id,name) values
('27603000-0000-0000-0000-000000000001','QA Registrations'),
('27603000-0000-0000-0000-000000000002','QA Other Company');
insert into public.company_members(company_id,user_id,role) values
('27603000-0000-0000-0000-000000000001','17603000-0000-0000-0000-000000000001','admin'),
('27603000-0000-0000-0000-000000000002','17603000-0000-0000-0000-000000000002','viewer');
set local role authenticated;
select set_config('request.jwt.claim.sub','17603000-0000-0000-0000-000000000001',true);
do $$
declare
 c uuid := '27603000-0000-0000-0000-000000000001';
 other_company uuid := '27603000-0000-0000-0000-000000000002';
 target uuid := '17603000-0000-0000-0000-000000000002';
 verified text := 'registration-verified@example.invalid';
 unverified text := 'registration-unverified@example.invalid';
 rec jsonb;
begin
 perform public.company_user_registration(c,'save',jsonb_build_object('email',unverified,'name','QA no verificado'));
 perform public.company_user_registration(c,'save',jsonb_build_object('email',verified,'name','QA verificado','phone','+50255550123'));
 perform public.company_user_registration(c,'save','{"email":"registration-new@example.invalid","name":"QA nuevo"}');
 rec := public.company_user_registration(c,'list')->'records';
 if not rec @> jsonb_build_array(jsonb_build_object('email',unverified,'status','registration'),jsonb_build_object('email',verified,'status','permissions'),jsonb_build_object('email','registration-new@example.invalid','status','registration')) then raise exception 'Incorrect pending states'; end if;
 begin
   perform public.company_user_registration(c,'save',jsonb_build_object('email',upper(verified),'name','QA duplicado'));
   raise exception 'Duplicate accepted';
 exception when raise_exception then
   if sqlerrm <> 'Este correo ya está registrado para esta empresa' then raise; end if;
 end;
 begin
   perform public.company_user_registration(other_company,'list');
   raise exception 'Cross-company read accepted';
 exception when insufficient_privilege then null;
 end;
 perform set_config('request.jwt.claim.sub',target::text,true);
 if public.company_permission(c,'read','identity') then raise exception 'Registration granted access'; end if;
 begin
   perform public.company_user_registration(c,'save',jsonb_build_object('email',verified,'name','Intruder'));
   raise exception 'Operator wrote pending registry';
 exception when insufficient_privilege then null;
 end;
 perform set_config('request.jwt.claim.sub','17603000-0000-0000-0000-000000000001',true);
 perform public.assign_member(c,verified,'editor');
 perform public.set_member_modules(c,target,'[{"module":"sales","read":true,"write":false}]');
 if not (public.company_user_registration(c,'list')->'records') @> jsonb_build_array(jsonb_build_object('email',verified,'status','active')) then raise exception 'Assignment did not update list'; end if;
 perform public.company_user_registration(c,'deactivate',jsonb_build_object('user',target));
 select value into strict rec from jsonb_array_elements(public.company_user_registration(c,'list')->'records') where value->>'email' = verified;
 if rec->>'status' <> 'inactive' then raise exception 'Incorrect inactive state'; end if;
 perform set_config('request.jwt.claim.sub',target::text,true);
 if public.company_permission(c,'read','identity') or not public.company_permission(other_company,'read','identity') then raise exception 'Incorrect deactivation scope'; end if;
 perform set_config('request.jwt.claim.sub','17603000-0000-0000-0000-000000000001',true);
 perform public.company_user_registration(c,'reactivate',jsonb_build_object('id',rec->>'id'));
 perform set_config('request.jwt.claim.sub',target::text,true);
 if not public.company_permission(c,'read','sales') or public.company_permission(c,'write','sales') then raise exception 'Custom permissions not restored'; end if;
end;
$$;

reset role;
update auth.users set email_confirmed_at = now() where email = 'registration-unverified@example.invalid';
set local role authenticated;
select set_config('request.jwt.claim.sub','17603000-0000-0000-0000-000000000001',true);
do $$
declare
  c uuid := '27603000-0000-0000-0000-000000000001';
  rec jsonb;
begin
  select value into strict rec
  from jsonb_array_elements(public.company_user_registration(c,'list')->'records')
  where value->>'email' = 'registration-unverified@example.invalid';
  if rec->>'status' <> 'permissions' then raise exception 'Verification did not update status'; end if;
  perform public.company_user_registration(c,'cancel',jsonb_build_object('id',rec->>'id'));
  if (public.company_user_registration(c,'list')->'records') @> '[{"email":"registration-unverified@example.invalid"}]' then
    raise exception 'Cancellation did not remove pending registration';
  end if;
end;
$$;
select 'PASS: pending registration, verified account, duplicates, tenant isolation, role assignment, scoped deactivation and access restoration' as result;
rollback;
