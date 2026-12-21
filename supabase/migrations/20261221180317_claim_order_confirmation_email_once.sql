create function public.claim_web_order_confirmation_email(p_company uuid,p_number text,p_receipt uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_order public.sales_orders%rowtype; v_email text;
begin
  select o.* into v_order from public.sales_orders o
  join access_private.operation_requests r on r.company_id=o.company_id and r.key=p_receipt
    and r.action='web_receive_v1' and r.result->>'number'=o.commercial_order_number
  where o.company_id=p_company and o.commercial_order_number=p_number and o.commercial_order_source='Web'
    and o.status not in ('cancelled','expired');
  if not found then return null; end if;
  v_email:=btrim(v_order.customer_snapshot->>'email');
  if not coalesce(length(v_email)<=254 and v_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$',false) then return null; end if;
  insert into access_private.operation_requests(company_id,key,action,payload,result)
  values(p_company,v_order.id,'web_order_confirmation_email','{}','{}')
  on conflict(company_id,key) do nothing;
  if not found then return null; end if;
  return jsonb_build_object('email',v_email,'name',v_order.customer_snapshot->>'name','number',v_order.commercial_order_number);
end;
$$;
revoke all on function public.claim_web_order_confirmation_email(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.claim_web_order_confirmation_email(uuid,text,uuid) to service_role;
