import PurchaseAmounts from "./PurchaseAmounts";
import { purchaseLineTotal } from "./purchase-line-model";
import PurchasePriceEditor from "./PurchasePriceEditor";
import SearchSelect from "./SearchSelect";
import { operation } from "./operations";
import ResponsiveTable from "./ResponsiveTable";
import { useEffect, useState } from "react";
import { AppButton } from "./AppIcon";
import { supabase } from "./client";
import { SearchField } from "./PoolControls";
import { compactMoney as money } from "./commercial-compact";
import { mutate, useOperation, type Row } from "./operations";
import { comparableDifference, offerValue, supplyTarget } from "./supply-planning";
import "./supply-planning.css";

type Selection = { selected: boolean; provider: string; offer: string; quantity: string; price: string; currency: string; unit: string; discount: string };
const blank = (currency: string): Selection => ({selected:false,provider:"",offer:"",quantity:"",price:"",currency,unit:"",discount:"0"});
const qty = (n: number | null) => n == null ? "—" : Number(n).toLocaleString("es-GT",{maximumFractionDigits:8});
const searchKey = (s: string) => s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
const asNumber = (value: unknown) => offerValue(value) ? Number(value) : null;
const unitPrice = (value:number|null,currency:string) => value==null?"Pendiente":currency==="GTQ"
  ?"Q"+new Intl.NumberFormat("en-GT",{minimumFractionDigits:2,maximumFractionDigits:6}).format(Number(value))
  : new Intl.NumberFormat("es-GT",{style:"currency",currency,maximumFractionDigits:6}).format(Number(value));
const pct = (n: number|null) => n == null ? "—" : (n>0?"+":"")+qty(Math.round(n*100)/100)+"%";

export default function SupplySuggestions({company,catalog,refresh,onPlanSaved}:{company:string;catalog:Row;refresh:number;onPlanSaved:()=>Promise<void>}) {
  const state=useOperation(company,"inventory");
  const [data,setData]=useState<Row>({articles:[],currency:"GTQ"});
  const [selection,setSelection]=useState<Record<string,Selection>>({});
  const [filter,setFilter]=useState("suggested"),[query,setQuery]=useState("");
  const [classification,setClassification]=useState(""),[origin,setOrigin]=useState(""),[provider,setProvider]=useState("");
  const [proposal,setProposal]=useState(false);
  const [notice,setNotice]=useState("");
  const [expanded,setExpanded]=useState("");
  const [mobileExpanded,setMobileExpanded]=useState<Record<string,boolean>>({});
  const load=async()=>{const result=await supabase.rpc("supply_planning",{p_company:company});if(result.error)throw result.error;setData(result.data);};
  useEffect(()=>{void state.run(load);},[company,refresh]);
  const [newSuppliers,setNewSuppliers]=useState<Row[]>([]);
  const [mode,setMode]=useState<"manual"|"suggested">("suggested");
  const suppliers=[...new Map<string,Row>([...(catalog.suppliers??[]),...newSuppliers].map(row=>[row.id,row])).values()];
  const units:Row[]=catalog.units??[];
  const articles=(data.articles as (Row & {id:string;name:string;kind:string;unit:string;unit_id:string|null;sku:string|null;classification:string;origin:string;physical:number;reserved:number;auto_purchase:boolean;draft_count:number;last:Row|null})[]).map(a=>{
    const minimum=asNumber(a.minimum),maximum=asNumber(a.maximum),available=Number(a.available);
    const target=supplyTarget(available,minimum,maximum,a.auto_purchase);
    const offers=(a.offers as Row[]).slice().sort((p,q)=>String(p.currency??"~").localeCompare(String(q.currency??"~"))||
      (asNumber(p.unit_cost)??Infinity)-(asNumber(q.unit_cost)??Infinity));
    const valid=offers.filter(o=>offerValue(o.unit_cost)&&o.currency&&Number(o.base_quantity)>0);
    const offerCurrencies=new Set(valid.map(o=>o.currency));
    const best=valid.find(o=>o.currency===data.currency)??valid.find(o=>o.currency===a.last?.currency)??
      (offerCurrencies.size===1?valid[0]:undefined);
    const preferred=a.last?.supplier_id
      ?valid.find(o=>o.supplier_id===a.last?.supplier_id&&o.id===a.last?.presentation_id&&o.currency===data.currency)
        ??valid.find(o=>o.supplier_id===a.last?.supplier_id&&o.currency===data.currency)
      :best;
    const chosen=selection[a.id]??{...blank(data.currency),provider:preferred?.supplier_id??a.last?.supplier_id??"",
      offer:preferred?.id??"",unit:preferred?.unit_id??a.unit_id??"",currency:preferred?.currency??data.currency,
      price:preferred?.amount==null?"":String(preferred.amount)};
    const offer=offers.find(o=>o.id===chosen.offer&&o.supplier_id===chosen.provider);
    const base=units.find(u=>u.id===a.unit_id);
    const unit=units.find(u=>u.id===chosen.unit);
    const conversion=base&&unit?Number(unit.base_factor)/Number(base.base_factor):1;
    const quantity=Number(chosen.quantity)*Number(offer?.base_quantity??conversion);
    const discount=Number(chosen.discount);
    const amount=quantity>0&&offerValue(chosen.price)?Math.round((Number(chosen.quantity)*Number(chosen.price)-discount)*100)/100:null;
    const difference=best&&a.last?comparableDifference(Number(best.unit_cost),asNumber(a.last.unit_cost),best.currency,a.last.currency):null;
    return {...a,base,preferred,minimum,maximum,available,target,offers,best,chosen,offer,quantity,amount,difference,
      projected:available+quantity,providerName:suppliers.find(s=>s.id===chosen.provider)?.name??offer?.supplier??"Por definir"};
  });
  type Article=typeof articles[number];
  const visible=articles.filter(a=>{
    if(classification&&a.classification!==classification||origin&&a.origin!==origin||
      provider&&a.last?.supplier_id!==provider&&!a.offers.some(o=>o.supplier_id===provider))return false;
    if(!searchKey([a.name,a.sku,a.last?.supplier,...a.offers.map(o=>o.supplier)].join(" ")).includes(searchKey(query.trim())))return false;
    if(mode==="manual") return a.kind==="material" && (Boolean(query.trim())||a.chosen.selected);
    switch(filter){
      case "suggested":return a.target.suggested>0;
      case "low":return a.target.triggered;
      case "no-parameters":return a.minimum==null&&a.maximum==null;
      case "no-supplier":return !a.last?.supplier_id&&!a.offers.length;
      case "no-price":return !a.offers.some(o=>offerValue(o.unit_cost));
      default:return true;
    }
  });
  const chosen=articles.filter(a=>a.chosen.selected);
  const update=(a:Article,patch:Partial<Selection>)=>setSelection(previous=>({...previous,[a.id]:{...(previous[a.id]??a.chosen),...patch}}));
  const groups=new Map<string,Article[]>();
  for(const a of chosen){
    const key=a.chosen.provider||"";
    groups.set(key,[...groups.get(key)??[],a]);
  }
  const missing=chosen.some(a=>!a.chosen.provider||!Number.isFinite(a.quantity)||a.quantity<=0||a.amount==null||a.amount<0||Number(a.chosen.discount)<0||((a.kind==="variant"||a.offer)&&!Number.isInteger(Number(a.chosen.quantity))));
  const moneyTotals=(items:Article[])=>{
    const totals=new Map<string,number>();
    items.forEach(a=>{if(a.amount!=null)totals.set(a.chosen.currency,(totals.get(a.chosen.currency)||0)+a.amount);});
    return [...totals].map(([currency,value])=>money(value,currency)).join(" · ");
  };
  const details=(a:Article)=><div className="supply-details">
    <p>Física {qty(a.physical)} · Reservada {qty(a.reserved)} · Disponible {qty(a.available)} {a.unit} · Objetivo {qty(a.target.target)} {a.unit}</p>
    {a.target.invalid&&<p role="status">El máximo es inferior al mínimo.</p>}
    {a.target.missingMinimum&&<p role="status">Falta configurar el mínimo.</p>}
    {!a.auto_purchase&&<p>Fabricación interna · solo selección manual.</p>}
    {a.draft_count>0&&<p role="status">Este material ya está incluido en {a.draft_count} {a.draft_count===1?"borrador vigente":"borradores vigentes"}.</p>}
    <div className="supply-fields">
      <label>Proveedor<SearchSelect value={a.chosen.provider} onChange={e=>{
        const id=e.target.value;
        const o=a.offers.find(o=>o.supplier_id===id&&o.currency===a.chosen.currency&&offerValue(o.amount));
        update(a,{provider:id,offer:o?.id??"",unit:o?.unit_id??a.unit_id??"",price:o?.amount==null?"":String(o.amount)});
      }}><option value="">Seleccionar</option>{suppliers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</SearchSelect></label>
      <label>Presentación<SearchSelect value={a.chosen.offer} onChange={e=>{
        const o=a.offers.find(o=>o.id===e.target.value);
        update(a,{offer:e.target.value,unit:o?.unit_id??a.unit_id??"",price:o?.amount==null?"":String(o.amount),currency:o?.currency??data.currency});
      }}><option value="">Sin presentación</option>{a.offers.filter(o=>o.supplier_id===a.chosen.provider).map(o=>
        <option key={o.id} value={o.id}>{o.presentation} · {o.quantity} {o.unit}</option>)}</SearchSelect></label>
      {a.kind==="material"&&<label>Unidad<SearchSelect disabled={!!a.offer} value={a.chosen.unit} onChange={e=>update(a,{unit:e.target.value,price:""})}>
        {units.filter(u=>u.dimension===a.base?.dimension).map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
      </SearchSelect></label>}
      <PurchaseAmounts quantity={a.chosen.quantity} price={a.chosen.price} discount={a.chosen.discount} currency={a.chosen.currency}
        quantityMinimum="0" quantityLabel={a.offer ? "Número de presentaciones" : "Cantidad real"} step={a.offer || a.kind==="variant" ? "1" : "any"}
        priceLabel={a.offer ? "Precio por presentación" : "Precio unitario"}
        onQuantity={value=>update(a,{quantity:value})} onPrice={value=>update(a,{price:value})} onDiscount={value=>update(a,{discount:value})}/>
      <label>Moneda<SearchSelect value={a.chosen.currency} onChange={e=>update(a,{currency:e.target.value,price:""})}>{[...new Set([data.currency,a.chosen.currency,...a.offers.map(o=>o.currency).filter(Boolean)])].map(c=><option key={c}>{c}</option>)}</SearchSelect></label>
    </div>
    <details className="commercial-details"><summary>Referencias comerciales</summary>
    <p>Última compra {a.last? <>{a.last.supplier||"Sin proveedor"} · {a.last.date} · {a.last.presentation||"Sin presentación"} · {qty(a.last.quantity)} {a.last.unit} · {money(a.last.amount,a.last.currency)} · {unitPrice(a.last.unit_cost,a.last.currency)} / {a.unit}</>:"Sin compras registradas"}</p>
    <ul>{a.offers.map(o=>{
      const best=a.offers.find(x=>x.currency===o.currency&&offerValue(x.unit_cost));
      const delta=best?comparableDifference(asNumber(o.unit_cost),asNumber(best.unit_cost),o.currency,best.currency):null;
      const url=/^https?:\/\//i.test(o.url??"")?o.url:null;
      return <li key={o.id}><strong>{o.supplier} · {o.presentation}</strong> · {qty(o.quantity)} {o.unit} · {money(o.amount,o.currency)} · {unitPrice(o.unit_cost,o.currency)} / {a.unit}
        {o.date&&<> · {o.date}</>}{o.id===best?.id?<> · Mejor precio registrado ({o.currency})</>:delta!=null&&<> · {pct(delta)} frente al mejor</>}
        {o.id===a.last?.presentation_id&&o.supplier_id===a.last?.supplier_id&&<> · Última compra</>}
        {url&&<> · <a href={url} target="_blank" rel="noreferrer">Ver referencia</a></>}
      </li>;
    })}</ul>
    {!a.offers.length&&<p>Sin presentaciones de proveedores registradas.</p>}
    <p>Precio vigente seleccionado {a.offer&&a.offer.currency===a.chosen.currency?unitPrice(a.offer.unit_cost,a.offer.currency)+" / "+a.unit+(a.offer.date?" · "+a.offer.date:""):"Sin precio registrado"}</p>
    {a.best&&<p>Mejor precio comparable {a.best.supplier} · {unitPrice(a.best.unit_cost,a.best.currency)} / {a.unit}
      {a.difference!=null&&<> · {unitPrice(Number(a.best.unit_cost)-Number(a.last?.unit_cost),a.best.currency)} ({pct(a.difference)}) frente a la última compra</>}</p>}
    {a.kind==="material"&&<PurchasePriceEditor company={company} article={{...a,unit_id:a.chosen.unit||a.unit_id,unit:a.unit,base_unit_id:a.unit_id}}
      supplier={a.chosen.provider} offer={a.offer} price={a.chosen.price} currency={a.chosen.currency} units={units}
      onSaved={async id=>{await load();if(a.offer)update(a,{offer:id});}}
      onSupplier={async id=>{const data=await operation(company,"inventory");setNewSuppliers(data.suppliers??[]);
        update(a,{provider:id,offer:"",price:""});await load();}}/>}
    </details>
    <p>Compra {qty(a.quantity)} {a.unit} · Proyectado {qty(a.projected)} {a.unit} · Importe {money(a.amount,a.chosen.currency)}</p>
    {a.maximum!=null&&a.projected>a.maximum&&<p role="status">La existencia proyectada supera el máximo.</p>}
  </div>;
  const checkbox=(a:Article)=><input type="checkbox" aria-label={"Seleccionar "+a.name} checked={a.chosen.selected}
    onChange={e=>update(a,{selected:e.target.checked,quantity:a.chosen.quantity||(mode==="manual"?"1":String(a.offer?Math.max(1,Math.ceil(a.target.suggested/Number(a.offer.base_quantity))):a.target.suggested||""))})}/>;
  return <section className="catalog supply-planning">
    <header className="supply-heading"><h2>Sugerencia de compras</h2><AppButton aria-label="Recalcular" iconKey="action.refresh" className="secondary" disabled={state.busy} onClick={()=>state.run(load)}>×</AppButton></header>
    {state.error&&<p role="alert" className="error">{state.error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {proposal?<section aria-label="Propuesta de compra">
      <h3>Propuesta de compra</h3>
      {[...groups].map(([provider,items])=><section className="supply-group" key={provider}><h4>{items[0].providerName}</h4>
        <ul>{items.map(a=><li key={a.id}>{a.name} · {a.offer?`${a.chosen.quantity} × ${a.offer.presentation} · `:""}{qty(a.quantity)} {a.unit} · {money(a.amount,a.chosen.currency)}</li>)}</ul>
        <strong>Subtotal {moneyTotals(items)||"pendiente"}</strong>
      </section>)}
      <p>{chosen.length} artículos · {groups.size} proveedores · Presupuesto {moneyTotals(chosen)||"pendiente"}</p>
      {chosen.some(a=>a.kind==="variant")&&<p>Las variantes compradas se incluyen en la copia. La orden existente registra únicamente materiales.</p>}
      {missing&&<p role="status">Completa proveedor, cantidad válida y precio para consolidar la propuesta.</p>}
      <div className="supply-footer">
        <AppButton className="secondary" onClick={()=>setProposal(false)}>Volver a selección</AppButton>
        <AppButton disabled={missing} onClick={()=>state.run(async()=>{
          const text=[...groups.values()].map(items=>[items[0].providerName,...items.map(a=>`${a.name}\t${a.offer?.presentation??""}\t${a.quantity} ${a.unit}\t${money(a.amount,a.chosen.currency)}`),`Subtotal ${moneyTotals(items)}`].join("\n")).join("\n\n");
          await navigator.clipboard.writeText(text+"\n\nPresupuesto "+moneyTotals(chosen));setNotice("Propuesta copiada.");
        })}>Copiar propuesta</AppButton>
        {state.canWrite&&<AppButton className="secondary" disabled={state.busy||missing||chosen.length>100||chosen.some(a=>a.kind!=="material")} onClick={()=>state.run(async()=>{
          await mutate(company,"purchase_plan_save",{lines:chosen.map(a=>({material_id:a.id,supplier_id:a.chosen.provider,unit_id:a.chosen.unit||a.unit_id,
            presentation_id:a.offer?.id,quantity:Number(a.chosen.quantity)*Number(a.offer?.quantity??1),
            unit_price:Number(a.chosen.price)/Number(a.offer?.quantity??1),currency:a.chosen.currency,discount:Number(a.chosen.discount),from_suggestion:true}))});
          setSelection({});setProposal(false);setNotice("Lista de compras actualizada. Las sugerencias que ya estaban pendientes se conservaron.");await onPlanSaved();
        })}>Agregar a la orden de compra</AppButton>}
      </div>
    </section>:<>
      <div role="group" aria-label="Modalidad de planificación" className="actions">
        <AppButton aria-pressed={mode==="manual"} className={mode==="manual"?"":"secondary"} onClick={()=>setMode("manual")}>Ingreso manual</AppButton>
        <AppButton aria-pressed={mode==="suggested"} className={mode==="suggested"?"":"secondary"} onClick={()=>setMode("suggested")}>Compra sugerida</AppButton>
      </div>
      <SearchField aria-label="Buscar artículo o proveedor" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Artículo, SKU o proveedor"/>
      {mode==="suggested"&&<div className="commercial-toggle supply-filters" role="group" aria-label="Filtros de abastecimiento">
        {[["suggested","Sugeridos"],["all","Todos"],["low","Bajo mínimo"],["no-parameters","Sin parámetros"],["no-supplier","Sin proveedor"],["no-price","Sin precio"]].map(([id,label])=><button key={id} className="secondary" aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</button>)}
      </div>}
      <details className="commercial-details"><summary>Filtros adicionales</summary><div className="supply-fields">
        <label>Clasificación<select value={classification} onChange={e=>setClassification(e.target.value)}><option value="">Todas</option>{[...new Set(articles.map(a=>a.classification).filter(Boolean))].map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Origen<select value={origin} onChange={e=>setOrigin(e.target.value)}><option value="">Todos</option>{[...new Set(articles.map(a=>a.origin).filter(Boolean))].map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Proveedor<select value={provider} onChange={e=>setProvider(e.target.value)}><option value="">Todos</option>{suppliers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      </div></details>

      <div className="supply-desktop">
        <div className="table-wrap"><ResponsiveTable><thead><tr>{["Selección","Material","Disponible","Sugerida","Proveedor",
          "Presentación / UM","Cantidad","Precio unitario","Importe"].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{visible.map(a=><tr key={a.id}>
            <td data-sort-value={Number(a.chosen.selected)}>{checkbox(a)}</td>
            <td data-sort-value={a.name}><button className="secondary" aria-expanded={expanded===a.id}
              onClick={()=>setExpanded(expanded===a.id?"":a.id)}>{a.name}</button></td>
            <td data-sort-value={a.available}>{qty(a.available)} {a.unit}</td>
            <td data-sort-value={a.target.suggested}>{mode==="suggested"?qty(a.target.suggested):"—"}</td>
            <td>{a.providerName}</td><td>{a.offer?.presentation??units.find(u=>u.id===a.chosen.unit)?.symbol??a.unit}</td>
            <td data-sort-value={a.chosen.quantity}>{a.chosen.quantity||"—"}</td>
            <td data-sort-value={a.chosen.price}>{unitPrice(asNumber(a.chosen.price),a.chosen.currency)}</td>
            <td data-sort-value={a.amount??""}>{money(a.amount,a.chosen.currency)}</td>
          </tr>)}</tbody>
        </ResponsiveTable></div>
        {visible.filter(a=>a.id===expanded).map(a=><section className="commercial-card" aria-label={`Detalle de ${a.name}`} key={a.id}>
          <h3>{a.name}{a.sku?" · "+a.sku:""}</h3>{details(a)}
        </section>)}
      </div>
      <div className="supply-mobile">{visible.map(a=><article key={a.id} className="commercial-card">
        <label className="supply-select">{checkbox(a)}<strong>{a.name}</strong></label><small>{[a.sku,a.unit,a.origin].filter(Boolean).join(" · ")}</small>
        <p className="supply-stats"><span>Disponible <strong>{qty(a.available)}</strong></span><span>Mín. {qty(a.minimum)} · Máx. {qty(a.maximum)}</span><span>Sugerida <strong>{qty(a.target.suggested)}</strong></span></p>
        <small>Última compra {a.last?`${a.last.supplier??"Sin proveedor"} · ${unitPrice(a.last.unit_cost,a.last.currency)} / ${a.unit}`:"sin registro"}</small>
        {a.best&&<small>Mejor precio {a.best.supplier} · {unitPrice(a.best.unit_cost,a.best.currency)} / {a.unit}{a.difference!=null?" · "+pct(a.difference):""}</small>}
        <details className="commercial-details" open={!!mobileExpanded[a.id]}
          onToggle={event=>{const open=event.currentTarget.open;setMobileExpanded(previous=>previous[a.id]===open?
            previous:{...previous,[a.id]:open});}}>
          <summary>Comparar y seleccionar compra</summary>{mobileExpanded[a.id]&&details(a)}
        </details>
      </article>)}</div>
      {!visible.length&&<p>No hay artículos para estos filtros.</p>}
      <div className="supply-footer"><span>{chosen.length} seleccionados</span><AppButton disabled={!chosen.length} onClick={()=>setProposal(true)}>Generar propuesta de compra</AppButton></div>
    </>}
  </section>;
}
