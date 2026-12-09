-- Keep free-text social/contact values in company settings. The public store
-- still applies its existing valid-HTTP-link filter when building its links.
do $migration$
declare
  definition text := pg_get_functiondef('access_private.save_company_settings(uuid,text,text,jsonb,jsonb,text)'::regprocedure);
  loop_start integer;
  loop_end integer;
begin
  loop_start := strpos(definition, $needle$for link in select value from jsonb_each(coalesce(p_details->'social','{}')) loop$needle$);
  if loop_start = 0 then raise exception 'No se encontró la validación de URLs de redes sociales'; end if;
  loop_end := loop_start + strpos(substring(definition from loop_start), 'end loop;') - 1;
  if loop_end < loop_start then raise exception 'No se encontró el cierre de la validación de redes sociales'; end if;
  definition := overlay(definition placing '' from loop_start for loop_end + length('end loop;') - loop_start);
  execute definition;
end
$migration$;

-- Pending order reads use current address/contact, courier-zone schedule and
-- company contact details. Confirmation stores those descriptions as history.
do $migration$
declare
  definition text := pg_get_functiondef('access_private.sales_fulfillment(uuid,text,uuid,jsonb)'::regprocedure);
  marker text;
begin
  marker := $old$'phone',coalesce((select bp.phone from public.business_partners bp where bp.company_id=c and bp.id=so.customer_id),so.customer_snapshot->>'phone'),$old$;
  if strpos(definition, marker) = 0 then raise exception 'No se encontró el teléfono del contacto seleccionado'; end if;
  definition := replace(definition, marker, $new$'phone',coalesce(
        (select case when nullif(trim(pa.phone),'') is not null then pa.phone end
          from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id),
        (select bp.phone from public.business_partners bp where bp.company_id=c and bp.id=so.customer_id),
        so.customer_snapshot->>'phone'),$new$);

  marker := $old$'delivery',case when so.status='pending' and so.fulfillment_stage='draft' and d.address_id is not null then$old$;
  if strpos(definition, marker) = 0 then raise exception 'No se encontró la carga de la dirección actual del pedido'; end if;
  definition := replace(definition, marker, $new$'delivery',case when so.status='pending' and so.fulfillment_stage='draft' then$new$);

  marker := $old$'current_address_instructions',(select pa.instructions from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id))$old$;
  if strpos(definition, marker) = 0 then raise exception 'No se encontró la carga de indicaciones de la dirección'; end if;
  definition := replace(definition, marker, $new$'current_address_instructions',(select pa.instructions from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id),
        'current_delivery_schedule',(select ct.delivery_schedule from public.courier_tariffs ct
          join public.business_partners courier on courier.company_id=ct.company_id and courier.id=d.courier_id and courier.is_courier
          where ct.company_id=c and ct.courier_id=d.courier_id and ct.mode=courier.courier_tariff_mode
            and ct.destination=case courier.courier_tariff_mode
              when 'general' then 'general'
              when 'zone' then coalesce((select pa.zone::text from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id),d.zone::text,d.destination)
              when 'department' then coalesce((select pa.department from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id),d.department,d.destination)
              else d.destination end
          limit 1))$new$);

  marker := $old$'document_brand',coalesce(so.customer_snapshot->'_document_brand',(select jsonb_build_object('name',co.name,'logo_path',cs.details->>'document_logo_path')
      from public.companies co left join public.company_settings cs on cs.company_id=co.id where co.id=c))$old$;
  if strpos(definition, marker) = 0 then raise exception 'No se encontró la marca del documento comercial'; end if;
  definition := replace(definition, marker, $new$'document_brand',case when so.status='pending' and so.fulfillment_stage='draft' then
      (select jsonb_build_object('name',co.name,'logo_path',cs.details->>'document_logo_path',
        'primary',cs.appearance->>'primary','whatsapp',coalesce(cs.details->>'whatsapp',''),
        'social',jsonb_build_object(
          'instagram',coalesce(cs.details#>>'{social,instagram,url}',''),
          'facebook',coalesce(cs.details#>>'{social,facebook,url}',''),
          'tiktok',coalesce(cs.details#>>'{social,tiktok,url}',''),
          'website',coalesce(cs.details#>>'{social,website,url}','')))
        from public.companies co left join public.company_settings cs on cs.company_id=co.id where co.id=c)
      else coalesce(so.customer_snapshot->'_document_brand',(select jsonb_build_object('name',co.name,'logo_path',cs.details->>'document_logo_path')
        from public.companies co left join public.company_settings cs on cs.company_id=co.id where co.id=c)) end$new$);

  marker := $old$if (data->>'expected_revision')::integer is distinct from so.revision then
   raise exception 'La factura cambió. Actualiza el listado antes de confirmar';
  end if;
  update public.sales_orders set customer_snapshot=customer_snapshot||jsonb_build_object($old$;
  if strpos(definition, marker) = 0 then raise exception 'No se encontró la validación de revisión al confirmar'; end if;
  definition := replace(definition, marker, $new$if (data->>'expected_revision')::integer is distinct from so.revision then
   raise exception 'La factura cambió. Actualiza el listado antes de confirmar';
  end if;
  if d.address_id is not null and not exists(select 1 from public.partner_addresses pa
      where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=d.address_id) then
   raise exception 'La dirección seleccionada ya no existe en la ficha del cliente. El pedido no se confirmó; edítalo y elige una dirección vigente.';
  end if;
  update public.sales_orders set customer_snapshot=customer_snapshot||jsonb_build_object($new$);

  marker := $old$'id',pa.id,'label',pa.label,'address',pa.address,'zone',pa.zone,'department',pa.department,'instructions',pa.instructions)$old$;
  if strpos(definition, marker) = 0 then raise exception 'No se encontró la instantánea de la dirección'; end if;
  definition := replace(definition, marker, $new$'id',pa.id,'label',pa.label,'address',pa.address,'zone',pa.zone,'department',pa.department,'instructions',pa.instructions,'phone',pa.phone)$new$);

  marker := $old$'_document_brand',(select jsonb_build_object('name',co.name,'logo_path',cs.details->>'document_logo_path')
      from public.companies co left join public.company_settings cs on cs.company_id=co.id where co.id=c))$old$;
  if strpos(definition, marker) = 0 then raise exception 'No se encontró la instantánea de marca al confirmar'; end if;
  definition := replace(definition, marker, $new$'_commercial_delivery_instructions',coalesce(
      (select bp.delivery_instructions from public.business_partners bp where bp.company_id=c and bp.id=so.customer_id),
      so.customer_snapshot->>'_commercial_delivery_instructions'),
    '_document_brand',(select jsonb_build_object('name',co.name,'logo_path',cs.details->>'document_logo_path',
      'primary',cs.appearance->>'primary','whatsapp',coalesce(cs.details->>'whatsapp',''),
      'social',jsonb_build_object(
        'instagram',coalesce(cs.details#>>'{social,instagram,url}',''),
        'facebook',coalesce(cs.details#>>'{social,facebook,url}',''),
        'tiktok',coalesce(cs.details#>>'{social,tiktok,url}',''),
        'website',coalesce(cs.details#>>'{social,website,url}','')))
      from public.companies co left join public.company_settings cs on cs.company_id=co.id where co.id=c))$new$);

  marker := $old$update public.order_lines ol set description=p.name||' · '||v.name
    from public.product_variants v join public.products p on p.company_id=v.company_id and p.id=v.product_id
    where ol.company_id=c and ol.order_id=so.id and ol.quantity>0 and v.company_id=c and v.id=ol.variant_id;$old$;
  if strpos(definition, marker) = 0 then raise exception 'No se encontró la actualización descriptiva de productos'; end if;
  definition := replace(definition, marker, $new$update public.order_lines ol set description=p.name||' · '||v.name
    from public.product_variants v join public.products p on p.company_id=v.company_id and p.id=v.product_id
    where ol.company_id=c and ol.order_id=so.id and ol.quantity>0 and v.company_id=c and v.id=ol.variant_id;
  update public.sales_deliveries sd set tariff_snapshot=coalesce(sd.tariff_snapshot,'{}'::jsonb)||jsonb_build_object(
      'delivery_schedule',coalesce((select ct.delivery_schedule from public.courier_tariffs ct
        join public.business_partners courier on courier.company_id=ct.company_id and courier.id=sd.courier_id and courier.is_courier
        where ct.company_id=c and ct.courier_id=sd.courier_id and ct.mode=courier.courier_tariff_mode
          and ct.destination=case courier.courier_tariff_mode
            when 'general' then 'general'
            when 'zone' then coalesce((select pa.zone::text from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=sd.address_id),sd.zone::text,sd.destination)
            when 'department' then coalesce((select pa.department from public.partner_addresses pa where pa.company_id=c and pa.partner_id=so.customer_id and pa.id=sd.address_id),sd.department,sd.destination)
            else sd.destination end
        limit 1),''))
    where sd.company_id=c and sd.order_id=so.id and sd.kind='courier';$new$);

  execute definition;
end
$migration$;

notify pgrst, 'reload schema';
