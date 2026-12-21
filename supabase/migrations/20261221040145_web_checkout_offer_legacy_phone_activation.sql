CREATE OR REPLACE FUNCTION access_private.receive_web_order(c uuid, k uuid, data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
<<receipt>>
declare
  actor uuid := auth.uid(); partner uuid; order_id uuid; internal_number bigint;
  cached access_private.operation_requests%rowtype; request jsonb;
  quote jsonb; line jsonb; answer jsonb; display_number text;
  full_name text := btrim(data->>'name');
  phone text := regexp_replace(coalesce(data->>'phone',''),'[^0-9]','','g');
  email text := lower(btrim(data->>'email'));
  department text := btrim(data->>'department');
  municipality text := btrim(data->>'municipality');
  address text := btrim(data->>'address');
  zone text := nullif(btrim(data->>'zone'),'');
  notes text := coalesce(btrim(data->>'instructions'),'');
  payment text := data->>'payment';
  delivery_on date;
  today date := (now() at time zone 'America/Guatemala')::date;
  pending boolean;
  shipping numeric;
begin
  if k is null or jsonb_typeof(data) is distinct from 'object' or length(data::text)>20000 then
    raise exception 'Pedido incompleto' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(c::text,0));
  request := jsonb_build_object('actor',actor,'checkout',data);
  select * into cached from access_private.operation_requests where company_id=c and key=k;
  if found then
    if cached.action is distinct from 'web_receive_v1' or cached.payload is distinct from request then
      raise exception 'Identificador de pedido no disponible' using errcode='22023';
    end if;
    return cached.result;
  end if;

  if length(phone)=11 and left(phone,3)='502' then phone:=substr(phone,4); end if;
  if not coalesce(length(full_name) between 2 and 120 and phone ~ '^[0-9]{8}$'
    and length(email)<=254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    and length(municipality) between 2 and 120 and length(address) between 5 and 500
    and coalesce(length(zone),0)<=40 and length(notes)<=500 and payment in ('cash','transfer')
    and (data->>'delivery_date') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$',false) then
    raise exception 'Revisa los datos de contacto, entrega y pago' using errcode='22023';
  end if;
  delivery_on := (data->>'delivery_date')::date;
  if delivery_on < today or extract(isodow from delivery_on)=7 then
    raise exception 'Fecha de entrega no disponible' using errcode='22023';
  end if;

  quote := public.web_cart_quote_v1(c,data->'items',department);
  if data->'expected_quote' is distinct from quote then
    raise exception 'La cotización cambió. Revisa los importes antes de continuar' using errcode='22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(quote->'lines') j
    left join public.inventory_balances b on b.company_id=c and b.item_kind='variant' and b.item_id=(j->>'variant')::uuid
    where coalesce(b.on_hand-b.blocked-b.reserved,0)<(j->>'quantity')::int
  ) then raise exception 'No se pudo confirmar la disponibilidad del carrito' using errcode='22023'; end if;
  if actor is not null then
    partner := access_private.commercial_partner(c);
    if partner is null then
      raise exception 'Completa la vinculación de tu cuenta antes de confirmar' using errcode='42501';
    end if;
  else
    if exists (
      select 1 from public.business_partners b where b.company_id=c and
      (lower(btrim(b.email))=receipt.email or exists (
        select 1 from unnest(array[b.phone,b.phone_secondary,b.whatsapp]) f(value)
        where regexp_replace(f.value,'[^0-9]','','g') in (receipt.phone,'502'||receipt.phone)
      ))
    ) then
      if exists (
        select 1 from public.business_partners b
        where b.company_id=c and b.is_customer and b.active and coalesce(btrim(b.email),'')=''
          and not exists (
            select 1 from access_private.web_customer_links l where l.company_id=c and l.partner_id=b.id
          )
          and exists (
            select 1 from unnest(array[b.phone,b.phone_secondary,b.whatsapp]) f(value)
            where regexp_replace(f.value,'[^0-9]','','g') in (receipt.phone,'502'||receipt.phone)
          )
      ) then
        raise exception 'Verifica tu identidad con OHANA para continuar con este contacto'
          using errcode='42501', detail='OHANA_LEGACY_PHONE';
      end if;
      raise exception 'Verifica tu identidad con OHANA para continuar con este contacto' using errcode='42501';
    end if;
    insert into public.business_partners(company_id,partner_type,name,legal_name,email,phone,whatsapp,whatsapp_same)
    values(c,'customer',full_name,full_name,email,'+502'||phone,'+502'||phone,true)
    returning id into partner;
    insert into public.partner_addresses(company_id,partner_id,label,address,department,municipality,zone,instructions,is_primary,web_customer_address)
    values(c,partner,'Principal',address,department,municipality,zone,notes,true,true);
  end if;

  pending := (quote->>'shipping_pending')::boolean;
  shipping := coalesce((quote->>'shipping')::numeric,0);
  insert into access_private.child_code_counters(company_id,kind,parent_id,last_value)
  values(c,'order',c,1)
  on conflict(company_id,kind,parent_id) do update set last_value=access_private.child_code_counters.last_value+1
  returning last_value into internal_number;
  insert into public.sales_orders(company_id,number,customer_id,customer_snapshot,currency,subtotal,shipping,total,delivery,payment,fulfillment_stage,commercial_order_source,web_shipping_pending)
  values(c,internal_number,partner,jsonb_build_object('name',full_name,'phone','+502'||phone,'email',email,
     'address',address,'department',department,'municipality',municipality,'zone',zone,'instructions',notes,'web_delivery_date',delivery_on),
    quote->>'currency',(quote->>'subtotal')::numeric,shipping,coalesce((quote->>'total')::numeric,(quote->>'subtotal')::numeric),
    'delivery',payment,'draft','Web',pending)
  returning id,commercial_order_number into order_id,display_number;

  for line in select value from jsonb_array_elements(quote->'lines') loop
    insert into public.order_lines(company_id,order_id,variant_id,description,attributes,weight_min,weight_max,quantity,unit_price,reserved_quantity)
    select c,order_id,v.id,coalesce(nullif(btrim(p.web_name),''),p.name)||' · '||v.name,
      v.attributes,v.weight_min,v.weight_max,(line->>'quantity')::integer,(line->>'unit_price')::numeric,0
    from public.product_variants v join public.products p on p.company_id=c and p.id=v.product_id
    where v.company_id=c and v.id=(line->>'variant')::uuid;
    if not found then raise exception 'No se pudo registrar una presentación' using errcode='22023'; end if;
  end loop;
  insert into public.sales_deliveries(company_id,order_id,kind,address,department,zone,shipping_charged,notes)
  values(c,order_id,'own',address,department,zone,shipping,notes);
  answer := jsonb_build_object('number',display_number,'subtotal',quote->'subtotal','shipping',quote->'shipping',
    'shipping_pending',pending,'total',quote->'total','currency',quote->'currency','delivery_date',delivery_on);
  insert into access_private.operation_requests(company_id,key,action,payload,result)
  values(c,k,'web_receive_v1',request,answer);
  return answer;
end;
$function$
