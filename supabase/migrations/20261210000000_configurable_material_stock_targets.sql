-- Configurable batch targets and shared-material minimum/maximum planning.
create function access_private.material_minimum_plan(c uuid,min_batches integer,max_batches integer) returns jsonb
language sql stable set search_path='' as $$
 with current_formulas as (
  select f.*,p.name product_name,count(*) over(partition by f.product_id) product_count
  from public.formulas f
  join public.products p on p.company_id=f.company_id and p.id=f.product_id and p.active
  where f.company_id=c and f.state='current'
 ), source_lines as (
  select f.id formula_id,f.product_id,f.product_name,f.name formula_name,f.product_count,f.estimated_units,
   i.material_id,i.quantity,i.quantity_basis,i.unit_id,i.density_g_ml density,
   u.dimension source_dimension,bu.dimension target_dimension,
   u.base_factor source_factor,bu.base_factor target_factor
  from current_formulas f
  join public.formula_ingredients i on i.company_id=c and i.formula_id=f.id
  join public.raw_materials m on m.company_id=c and m.id=i.material_id
  left join public.units u on u.company_id=c and u.id=i.unit_id
  left join public.units bu on bu.company_id=c and bu.id=m.unit_id
 ), scaled as (
  select s.*,targets.target,targets.batch_count,
   access_private.planned_material_quantity(s.quantity,s.quantity_basis,targets.batch_count,
    s.estimated_units*targets.batch_count) q
  from source_lines s
  cross join lateral(values('minimum',min_batches),('maximum',max_batches)) targets(target,batch_count)
 ), converted as (
  select *,case
   when product_count<>1 then 'El producto tiene m�s de una f�rmula vigente'
   when q is null or q<=0 then 'Cantidad o unidades estimadas pendientes'
   when source_factor is null or target_factor is null or target_factor<=0 then 'Unidad de inventario o conversi�n no disponible'
   when source_dimension<>target_dimension and not coalesce(source_dimension in('mass','volume') and target_dimension in('mass','volume') and density>0,false) then 'Unidades incompatibles o falta densidad'
  end error,
  case
   when source_dimension=target_dimension then q*source_factor/nullif(target_factor,0)
   when source_dimension='volume' and target_dimension='mass' and density>0 then q*source_factor*density/nullif(target_factor,0)
   when source_dimension='mass' and target_dimension='volume' and density>0 then q*source_factor/density/nullif(target_factor,0)
  end converted
  from scaled
 ), totals as (
  select material_id,
   count(*) filter(where target='minimum') uses_minimum,
   count(*) filter(where target='maximum') uses_maximum,
   string_agg(distinct case when error is not null then product_name||' / '||formula_name||': '||error end,'; ') error,
   case when bool_or(error is not null or converted is null) filter(where target='minimum') then null
    else round(sum(converted) filter(where target='minimum'),8) end suggested_minimum,
   case when bool_or(error is not null or converted is null) filter(where target='maximum') then null
    else round(sum(converted) filter(where target='maximum'),8) end suggested_maximum
  from converted group by material_id
 ), rows as (
  select m.id,m.name,m.sku,m.minimum_stock current_minimum,m.maximum_stock current_maximum,bu.symbol unit,
   coalesce(t.uses_minimum,0) uses,coalesce(t.uses_minimum,0) uses_minimum,
   coalesce(t.uses_maximum,0) uses_maximum,t.suggested_minimum,t.suggested_maximum,
   t.suggested_minimum suggested,
   case when t.suggested_minimum>=1e15 or t.suggested_maximum>=1e15 then 'Cantidad calculada fuera del rango permitido' else t.error end error
  from public.raw_materials m
  left join public.units bu on bu.company_id=c and bu.id=m.unit_id
  left join totals t on t.material_id=m.id
  where m.company_id=c
 ) select coalesce(jsonb_agg(to_jsonb(rows) order by name,id),'[]'::jsonb) from rows
$$;
revoke all on function access_private.material_minimum_plan(uuid,integer,integer) from public,anon,authenticated;

create or replace function access_private.material_minimum_stock(c uuid,action text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare plan jsonb;r jsonb;token text;new_minimum integer:=0;updated_minimum integer:=0;new_maximum integer:=0;updated_maximum integer:=0;kept_count integer:=0;unused_count integer:=0;error_count integer:=0;choice text;min_batches integer;max_batches integer;settings jsonb;old_value numeric;suggested_value numeric;target text;
begin
 if auth.uid() is null or not public.company_permission(c,'write','catalog') then raise exception 'No tienes permisos para configurar m�nimos' using errcode='42501';end if;
 if action not in('preview','apply') then raise exception 'Acci�n no v�lida';end if;
 perform pg_advisory_xact_lock(hashtextextended(c::text,0));
 select details into settings from public.company_settings where company_id=c;
 min_batches:=case when settings->>'inventory_minimum_batches' ~ '^[1-9][0-9]{0,8}$' then (settings->>'inventory_minimum_batches')::integer else 2 end;
 max_batches:=case when settings->>'inventory_maximum_batches' ~ '^[1-9][0-9]{0,8}$' then (settings->>'inventory_maximum_batches')::integer else 6 end;
 if max_batches<min_batches then raise exception 'La cantidad de lotes para el m�ximo debe ser igual o mayor que la del m�nimo';end if;
 if action='apply' then perform id from public.raw_materials where company_id=c order by id for update;end if;
 plan:=access_private.material_minimum_plan(c,min_batches,max_batches);
 token:=md5(plan::text||':'||min_batches::text||':'||max_batches::text);
 if action='preview' then return jsonb_build_object('rows',plan,'token',token,'minimum_batches',min_batches,'maximum_batches',max_batches);end if;
 if data->>'token' is distinct from token then raise exception 'Los materiales, las f�rmulas o la configuraci�n cambiaron. Vuelve a calcular antes de aplicar los m�nimos y m�ximos';end if;
 for r in select value from jsonb_array_elements(plan) loop
  if r->>'error' is not null then error_count:=error_count+1;
  elsif (r->>'uses')::integer=0 then unused_count:=unused_count+1;
  else
   foreach target in array array['minimum','maximum'] loop
    old_value:=case when target='minimum' then nullif(r->>'current_minimum','')::numeric else nullif(r->>'current_maximum','')::numeric end;
    suggested_value:=case when target='minimum' then nullif(r->>'suggested_minimum','')::numeric else nullif(r->>'suggested_maximum','')::numeric end;
    if old_value is null or (target='minimum' and old_value=0) then
     update public.raw_materials set
      minimum_stock=case when target='minimum' then suggested_value else minimum_stock end,
      maximum_stock=case when target='maximum' then suggested_value else maximum_stock end
     where company_id=c and id=(r->>'id')::uuid;
     if target='minimum' then new_minimum:=new_minimum+1;else new_maximum:=new_maximum+1;end if;
    elsif old_value is distinct from suggested_value then
     choice:=case
      when jsonb_typeof(data->'choices'->(r->>'id'))='object' then coalesce(data->'choices'->(r->>'id')->>target,'keep')
      when target='minimum' then coalesce(data->'choices'->>(r->>'id'),'keep')
      else 'keep'
     end;
     if choice not in('keep','update') then raise exception 'Selecciona Actualizar o Mantener para m�nimo y m�ximo';end if;
     if choice='update' then
      update public.raw_materials set
       minimum_stock=case when target='minimum' then suggested_value else minimum_stock end,
       maximum_stock=case when target='maximum' then suggested_value else maximum_stock end
      where company_id=c and id=(r->>'id')::uuid;
      if target='minimum' then updated_minimum:=updated_minimum+1;else updated_maximum:=updated_maximum+1;end if;
     else kept_count:=kept_count+1;end if;
    else kept_count:=kept_count+1;end if;
   end loop;
  end if;
 end loop;
 return jsonb_build_object('processed',jsonb_array_length(plan),'assigned',new_minimum,'updated',updated_minimum,'assigned_minimum',new_minimum,'updated_minimum',updated_minimum,'assigned_maximum',new_maximum,'updated_maximum',updated_maximum,'kept',kept_count,'unused',unused_count,'errors',error_count);
end $$;
notify pgrst,'reload schema';

