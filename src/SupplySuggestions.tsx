import { adminMoney } from "./admin-presentation";
import { AdminFilters } from "./AdminLayout";
import PurchaseAmounts from "./PurchaseAmounts";
import { purchaseLineTotal } from "./purchase-line-model";
import PurchasePriceEditor from "./PurchasePriceEditor";
import PurchaseSupplierPicker from "./PurchaseSupplierPicker";
import SearchSelect from "./SearchSelect";
import { operation } from "./operations";
import ResponsiveTable from "./ResponsiveTable";
import { useEffect, useState } from "react";
import { AppButton, AppIcon } from "./AppIcon";
import { supabase } from "./client";
import { SearchField } from "./PoolControls";
import { compactMoney as money } from "./commercial-compact";
import { mutate, useOperation, type Row } from "./operations";
import { comparableDifference, estimatedPurchaseAmount, offerValue, supplierQuoteMessage, summarizeCurrencyAmounts, supplyTarget } from "./supply-planning";
import "./supply-planning.css";

type Selection = { selected: boolean; provider: string; offer: string; quantity: string; price: string; currency: string; unit: string; discount: string };
const blank = (currency: string): Selection => ({selected:false,provider:"",offer:"",quantity:"",price:"",currency,unit:"",discount:"0"});
const qty = (n: number | null) => n == null ? "—" : Number(n).toLocaleString("es-GT",{maximumFractionDigits:8});
const searchKey = (s: string) => s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
const asNumber = (value: unknown) => offerValue(value) ? Number(value) : null;
const unitPrice = (value: number | null, currency: string) => adminMoney(value, currency, 6);
const pct = (n: number|null) => n == null ? "—" : (n>0?"+":"")+qty(Math.round(n*100)/100)+"%";

export default function SupplySuggestions({company,catalog,refresh,onPlanSaved,plannedLines=[]}:{company:string;catalog:Row;refresh:number;onPlanSaved:()=>Promise<void>;plannedLines?:Row[]}) {
  const state=useOperation(company,"inventory");
  const [data,setData]=useState<Row>({articles:[],currency:"GTQ"});
  const [selection,setSelection]=useState<Record<string,Selection>>({});
  const [filter,setFilter]=useState("suggested"),[query,setQuery]=useState("");
  const [classification,setClassification]=useState(""),[origin,setOrigin]=useState(""),[provider,setProvider]=useState("");
  const [proposal,setProposal]=useState(false);
  const [notice,setNotice]=useState("");
  const [editingId,setEditingId]=useState("");
  const [editingValues,setEditingValues]=useState<Selection|null>(null);
  const [canManageCatalog,setCanManageCatalog]=useState(false);
  const [offerForm,setOfferForm]=useState(false);
  const [offerDraft,setOfferDraft]=useState({name:"",unit:"",quantity:"1"});
  const [dialogError,setDialogError]=useState("");
  const [expanded,setExpanded]=useState("");
  const [mobileExpanded,setMobileExpanded]=useState<Record<string,boolean>>({});
  const load=async()=>{const result=await supabase.rpc("supply_planning",{p_company:company});if(result.error)throw result.error;setData(result.data);return result.data as Row;};
  useEffect(()=>{void state.run(async()=>{await load();});},[company,refresh]);
  useEffect(()=>{
    let live=true;
    supabase.rpc("company_permission",{p_company:company,p_action:"manage"})
      .then(result=>{if(live)setCanManageCatalog(!result.error&&result.data===true);},()=>{if(live)setCanManageCatalog(false);});
    return()=>{live=false;};
  },[company]);
  const [newSuppliers,setNewSuppliers]=useState<Row[]>([]);
  const suppliers=[...new Map<string,Row>([...(catalog.suppliers??[]),...newSuppliers].map(row=>[row.id,row])).values()];
  const activeSuppliers=suppliers.filter(row=>row.active!==false&&row.is_supplier!==false);
  const units:Row[]=catalog.units??[];
  const articles=(data.articles as (Row & {id:string;name:string;kind:string;unit:string;unit_id:string|null;sku:string|null;classification:string;origin:string;physical:number;reserved:number;auto_purchase:boolean;include_in_inventory_planning?:boolean;draft_count:number;last:Row|null})[])
    .filter(a=>a.kind!=="material"||a.include_in_inventory_planning!==false).map(a=>{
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
    const estimatedAmount=best?estimatedPurchaseAmount(target.suggested,best.unit_cost):null;
    const difference=best&&a.last?comparableDifference(Number(best.unit_cost),asNumber(a.last.unit_cost),best.currency,a.last.currency):null;
    return {...a,base,preferred,minimum,maximum,available,target,offers,best,chosen,offer,quantity,amount,difference,
      estimatedAmount,projected:available+quantity,providerName:activeSuppliers.find(s=>s.id===chosen.provider)?.name??offer?.supplier??"Por definir"};
  });
  type Article=typeof articles[number];
  const visible=articles.filter(a=>{
    if(classification&&a.classification!==classification||origin&&a.origin!==origin||
      provider&&a.last?.supplier_id!==provider&&a.chosen.provider!==provider&&!a.offers.some(o=>o.supplier_id===provider))return false;
    if(!searchKey([a.name,a.sku,a.last?.supplier,a.providerName,...a.offers.map(o=>o.supplier)].join(" ")).includes(searchKey(query.trim())))return false;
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
  const editingArticle=articles.find(a=>a.id===editingId);
  const summaries=(items:Article[],estimate=false)=>summarizeCurrencyAmounts(items.map(a=>({
    currency:estimate?a.best?.currency??"":a.chosen.currency,
    amount:estimate?a.estimatedAmount:a.amount
  })));
  const summaryText=(items:Article[],estimate=false)=>summaries(items,estimate)
    .filter(row=>row.priced||row.pending)
    .map(row=>`${row.priced?money(row.total,row.currency):"Pendiente"}${row.pending?` · ${row.pending} pendiente${row.pending===1?"":"s"}`:""}`)
    .join(" · ")||"Pendiente";
  const providerCount=new Set(chosen.map(a=>a.chosen.provider).filter(Boolean)).size;
  const estimatedPending=(items:Article[])=>summaries(items,true).reduce((n,row)=>n+row.pending,0);
  const openProposalEdit=(a:Article)=>{setEditingId(a.id);setEditingValues({...a.chosen});setOfferForm(false);setDialogError("");};
  const changeProposalSupplier=async(id:string)=>{
    if(!editingArticle||!editingValues)return;
    const prior=editingArticle.offer;
    const match=editingArticle.offers.find(o=>o.supplier_id===id&&o.unit_id===prior?.unit_id&&
      Number(o.quantity)===Number(prior?.quantity));
    if(id&&!match){
      const refreshed=await load().catch(()=>data);
      const rows=(refreshed.articles??[]) as Row[];
      const article=rows.find(row=>row.id===editingArticle.id);
      const offers=(article?.offers??[]) as Row[];
      const current=offers.find(o=>o.supplier_id===id&&o.unit_id===prior?.unit_id&&Number(o.quantity)===Number(prior?.quantity));
      setEditingValues({...editingValues,provider:id,offer:current?.id??"",unit:current?.unit_id??editingArticle.unit_id??"",
        currency:current?.currency??data.currency,price:current?.amount==null?"":String(current.amount),
        quantity:current?String(Math.max(1,Math.ceil(editingArticle.target.suggested/Number(current.base_quantity||1)))):
          String(editingArticle.target.suggested||editingValues.quantity||"")});
      return;
    }
    setEditingValues({...editingValues,provider:id,offer:match?.id??"",unit:match?.unit_id??editingArticle.unit_id??"",
      currency:match?.currency??data.currency,price:match?.amount==null?"":String(match.amount),
      quantity:match?String(Math.max(1,Math.ceil(editingArticle.target.suggested/Number(match.base_quantity||1)))):
        String(editingArticle.target.suggested||editingValues.quantity||"")});
  };
  const createPresentation=async()=>{
    if(!editingArticle||!editingValues||!offerDraft.name.trim()||!offerDraft.unit||!(Number(offerDraft.quantity)>0)){
      setDialogError("Completa nombre, unidad y contenido válido de la presentación.");return;
    }
    if(!editingValues.provider){setDialogError("Selecciona un proveedor.");return;}
    const existing=await supabase.from("presentations").select("id,name,unit_id,quantity")
      .eq("company_id",company).eq("raw_material_id",editingArticle.id).eq("supplier_id",editingValues.provider).eq("active",true);
    if(existing.error)throw existing.error;
    const duplicate=(existing.data??[]).some(row=>String(row.name).trim().toLocaleLowerCase("es")===offerDraft.name.trim().toLocaleLowerCase("es")&&
      row.unit_id===offerDraft.unit&&Number(row.quantity)===Number(offerDraft.quantity));
    if(duplicate){setDialogError("Esa presentación ya está registrada para el proveedor.");return;}
    const result=await supabase.from("presentations").insert({company_id:company,raw_material_id:editingArticle.id,
      supplier_id:editingValues.provider,unit_id:offerDraft.unit,name:offerDraft.name.trim(),quantity:Number(offerDraft.quantity)})
      .select("id").single();
    if(result.error)throw result.error;
    const refreshed=await load();
    const article=(refreshed.articles??[]).find((row:Row)=>row.id===editingArticle.id);
    const created=(article?.offers??[]).find((row:Row)=>row.id===result.data.id) as Row|undefined;
    setEditingValues({...editingValues,offer:result.data.id,unit:offerDraft.unit,price:"",currency:created?.currency??data.currency,
      quantity:String(Math.max(1,Math.ceil(editingArticle.target.suggested/Number(created?.base_quantity||offerDraft.quantity))))});
    setOfferForm(false);setOfferDraft({name:"",unit:"",quantity:"1"});setDialogError("Presentación asociada. Registra el precio cuando el proveedor lo confirme.");
  };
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
    <div className="supply-guide-list">
      <div className="supply-guide-row"><span>Existencia física</span><strong>{qty(a.physical)} {a.unit}</strong></div>
      <div className="supply-guide-row"><span>Existencia reservada</span><strong>{qty(a.reserved)} {a.unit}</strong></div>
      <div className="supply-guide-row"><span>Existencia disponible</span><strong>{qty(a.available)} {a.unit}</strong></div>
      <div className="supply-guide-row"><span>Existencia objetivo</span><strong>{qty(a.target.target)} {a.unit}</strong></div>
    </div>
    {a.target.invalid&&<p role="status">El máximo es inferior al mínimo.</p>}
    {a.target.missingMinimum&&<p role="status">Falta configurar el mínimo.</p>}
    {!a.auto_purchase&&<p>Fabricación interna · solo selección manual.</p>}
    {a.draft_count>0&&<p role="status">Este material ya está incluido en {a.draft_count} {a.draft_count===1?"borrador vigente":"borradores vigentes"}.</p>}
    <div className="supply-fields">
      <label className="supply-field-full">Proveedor<SearchSelect value={a.chosen.provider} onChange={e=>{
        const id=e.target.value;
        const o=a.offers.find(o=>o.supplier_id===id&&o.currency===a.chosen.currency&&offerValue(o.amount));
        update(a,{provider:id,offer:o?.id??"",unit:o?.unit_id??a.unit_id??"",price:o?.amount==null?"":String(o.amount)});
      }}><option value="">Seleccionar</option>{activeSuppliers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</SearchSelect></label>
      <label className="supply-field-full">Presentación<SearchSelect value={a.chosen.offer} onChange={e=>{
        const o=a.offers.find(o=>o.id===e.target.value);
        update(a,{offer:e.target.value,unit:o?.unit_id??a.unit_id??"",price:o?.amount==null?"":String(o.amount),currency:o?.currency??data.currency});
      }}><option value="">Sin presentación</option>{a.offers.filter(o=>o.supplier_id===a.chosen.provider).map(o=>
        <option key={o.id} value={o.id}>{o.presentation} · {o.quantity} {o.unit}</option>)}</SearchSelect></label>
      <div className="supply-commercial-row">
      {a.kind==="material"&&<label>Unidad<SearchSelect disabled={!!a.offer} value={a.chosen.unit} onChange={e=>update(a,{unit:e.target.value,price:""})}>
        {units.filter(u=>u.dimension===a.base?.dimension).map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
      </SearchSelect></label>}
      <label>Moneda<SearchSelect value={a.chosen.currency} onChange={e=>update(a,{currency:e.target.value,price:""})}>{[...new Set([data.currency,a.chosen.currency,...a.offers.map(o=>o.currency).filter(Boolean)])].map(c=><option key={c}>{c}</option>)}</SearchSelect></label>
      </div>
      <div className="supply-amounts-compact"><PurchaseAmounts quantity={a.chosen.quantity} price={a.chosen.price} discount={a.chosen.discount} currency={a.chosen.currency}
        quantityMinimum="0" quantityLabel={a.offer ? "Número de presentaciones" : "Cantidad real"} step={a.offer || a.kind==="variant" ? "1" : "any"}
        priceLabel={a.offer ? "Precio por presentación" : "Precio unitario"}
        onQuantity={value=>update(a,{quantity:value})} onPrice={value=>update(a,{price:value})} onDiscount={value=>update(a,{discount:value})}/></div>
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
    <div className="supply-guide-list supply-purchase-summary">
      <div className="supply-guide-row"><span>Cantidad total a comprar</span><strong>{qty(a.quantity)} {a.unit}</strong></div>
      <div className="supply-guide-row"><span>Existencia proyectada</span><strong>{qty(a.projected)} {a.unit}</strong></div>
      <div className="supply-guide-row"><span>Importe de compra configurado</span><strong>{money(a.amount,a.chosen.currency)}</strong></div>
    </div>
    {a.maximum!=null&&a.projected>a.maximum&&<p role="status">La existencia proyectada supera el máximo.</p>}
  </div>;
  const checkbox=(a:Article)=><input type="checkbox" aria-label={"Seleccionar "+a.name} checked={a.chosen.selected}
    onChange={e=>update(a,{selected:e.target.checked,quantity:a.chosen.quantity||(String(a.offer?Math.max(1,Math.ceil(a.target.suggested/Number(a.offer.base_quantity))):a.target.suggested||""))})}/>;
  const addToList = state.canWrite&&<AppButton className="secondary" disabled={state.busy||!chosen.length||missing||chosen.length>100||chosen.some(a=>a.kind!=="material")} onClick={()=>state.run(async()=>{
          await mutate(company,"purchase_plan_save",{lines:chosen.map(a=>({material_id:a.id,supplier_id:a.chosen.provider,unit_id:a.chosen.unit||a.unit_id,
            presentation_id:a.offer?.id,quantity:Number(a.chosen.quantity)*Number(a.offer?.quantity??1),
            unit_price:Number(a.chosen.price)/Number(a.offer?.quantity??1),currency:a.chosen.currency,discount:Number(a.chosen.discount),from_suggestion:true}))});
          setSelection({});setProposal(false);setNotice("Lista de compras actualizada. Las sugerencias que ya estaban pendientes se conservaron.");await onPlanSaved();
        })}>Agregar a lista de compras</AppButton>;
  return <section className="catalog supply-planning">
    {state.error&&<p role="alert" className="error">{state.error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {proposal?<section aria-label="Propuesta de compra" className="supply-proposal-view">
      <div className="supply-proposal-heading"><h3>Propuesta de compra</h3><span>{chosen.length} artículos · {providerCount} proveedores</span>
        <AppButton className="secondary" iconKey="action.copy" onClick={()=>state.run(async()=>{
          const text=[...groups.values()].map(items=>[items[0].providerName,...items.map(a=>`${a.name}\t${a.offer?.presentation??""}\t${a.quantity} ${a.unit}\t${money(a.amount,a.chosen.currency)}`),`Subtotal ${moneyTotals(items)}`].join("\n")).join("\n\n");
          await navigator.clipboard.writeText(text+"\n\nPresupuesto "+moneyTotals(chosen));setNotice("Propuesta interna copiada.");
        })}>Copiar control interno</AppButton></div>
      {[...groups].map(([providerId,items])=><section className="supply-group" key={providerId}><header><h4>{items[0].providerName}</h4>
        <AppButton className="secondary supply-copy-quote" iconKey="action.copy" title={`Copiar mensaje para ${items[0].providerName}`} disabled={!providerId}
          onClick={()=>state.run(async()=>{await navigator.clipboard.writeText(supplierQuoteMessage(items.map(a=>({name:a.name,
            packageCount:a.chosen.quantity,packageQuantity:a.offer?.quantity,packageUnit:a.offer?.unit??a.unit,
            totalQuantity:a.offer?undefined:a.quantity,totalUnit:a.unit,
            note:[...new Set(plannedLines.filter(line=>line.material_id===a.id&&line.supplier_id===providerId)
              .map(line=>String(line.notes??"")).filter(note=>note.trim()))].join("\n")}))));setNotice(`Mensaje para ${items[0].providerName} copiado.`);})}>Copiar mensaje</AppButton>
      </header><ul>{items.map(a=><li key={a.id} className="supply-proposal-line">
        <div><strong>{a.name}</strong><small>{a.offer?`${a.chosen.quantity} × ${a.offer.quantity} ${a.offer.unit} · `:""}{qty(a.quantity)} {a.unit}</small></div>
        <strong className="supply-line-amount">{a.amount==null?"Pendiente":money(a.amount,a.chosen.currency)}</strong>
        <AppButton className="icon-only secondary" iconKey="action.edit" aria-label={`Editar ${a.name}`} title={`Editar ${a.name}`} onClick={()=>openProposalEdit(a)} />
      </li>)}</ul>
      <div className="supply-group-subtotal"><span>Subtotal</span><strong>{summaryText(items)}</strong></div>
      </section>)}
      <section className="supply-proposal-total"><span>Resumen general · {chosen.length} artículos · {providerCount} proveedores</span>
        <strong>Presupuesto total: {summaryText(chosen)}</strong>{estimatedPending(chosen)>0&&<small>Presupuesto incompleto · {estimatedPending(chosen)} materiales sin precio estimado</small>}
      </section>
      {chosen.some(a=>a.kind==="variant")&&<p>Las variantes compradas se incluyen en la copia. La orden existente registra únicamente materiales.</p>}
      {missing&&<p role="status">Completa proveedor, cantidad válida y precio para agregar la propuesta a la lista.</p>}
      <div className="supply-footer">
        <span className="supply-footer-summary">{chosen.length} artículos · {providerCount} proveedores · {summaryText(chosen)}</span>
        <AppButton className="secondary" onClick={()=>setProposal(false)}>Volver a selección</AppButton>
        {addToList}
      </div>
    </section>:<>
      <div className="purchase-filter-row">
      <SearchField aria-label="Buscar artículo o proveedor" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Artículo, SKU o proveedor"/>
      <div className="commercial-toggle supply-filters" role="group" aria-label="Filtros de abastecimiento">
        {[["suggested","Sugeridos"],["all","Todos"],["low","Bajo mínimo"],["no-parameters","Sin parámetros"],["no-supplier","Sin proveedor"],["no-price","Sin precio"]].map(([id,label])=><button key={id} className="secondary" aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</button>)}
      </div>
      </div>
      <AdminFilters active={Boolean(classification || origin || provider)} className="supply-fields"
        onClear={()=>{setClassification("");setOrigin("");setProvider("");}}>
        <label>Clasificación<SearchSelect value={classification} onChange={e=>setClassification(e.target.value)}><option value="">Todas</option>{[...new Set(articles.map(a=>a.classification).filter(Boolean))].map(c=><option key={c}>{c}</option>)}</SearchSelect></label>
        <label>Origen<SearchSelect value={origin} onChange={e=>setOrigin(e.target.value)}><option value="">Todos</option>{[...new Set(articles.map(a=>a.origin).filter(Boolean))].map(c=><option key={c}>{c}</option>)}</SearchSelect></label>
        <label>Proveedor<SearchSelect value={provider} onChange={e=>setProvider(e.target.value)}><option value="">Todos</option>{suppliers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</SearchSelect></label>
      </AdminFilters>

      <div className="supply-desktop">
        <div className="table-wrap"><ResponsiveTable><thead><tr>{["Selección","Material","Disponible","Sugerida","Proveedor",
          "Presentación / UM","Cantidad","Precio unitario","Compra configurada"].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{visible.map(a=><tr key={a.id}>
            <td data-sort-value={Number(a.chosen.selected)}>{checkbox(a)}</td>
            <td data-sort-value={a.name}><button type="button" className="commercial-link" aria-expanded={expanded===a.id}
              onClick={()=>setExpanded(expanded===a.id?"":a.id)}>{a.name}</button></td>
            <td data-sort-value={a.available}>{qty(a.available)} {a.unit}</td>
            <td data-sort-value={a.target.suggested}>{qty(a.target.suggested)} {a.unit}</td>
            <td>{a.providerName}</td><td>{a.offer?.presentation??units.find(u=>u.id===a.chosen.unit)?.symbol??a.unit}</td>
            <td data-sort-value={a.chosen.quantity}>{a.chosen.quantity||"—"}</td>
            <td data-sort-value={a.chosen.price}>{unitPrice(asNumber(a.chosen.price),a.chosen.currency)}
              <small>{a.offer ? "Por presentación" : "Por " + (units.find(u=>u.id===a.chosen.unit)?.symbol ?? a.unit)}</small>
              {a.offer && <small>{unitPrice(asNumber(a.chosen.price) === null ? null : Number(a.chosen.price) / Number(a.offer.base_quantity),a.chosen.currency)} / {a.unit}</small>}</td>
            <td data-sort-value={a.amount??""}>{a.amount==null?"Pendiente":money(a.amount,a.chosen.currency)}
              <small>Estimado sugerido: {a.estimatedAmount==null?"Pendiente":money(a.estimatedAmount,a.best?.currency)}</small></td>
          </tr>)}</tbody>
        </ResponsiveTable></div>
        {visible.filter(a=>a.id===expanded).map(a=><section className="commercial-card" aria-label={`Detalle de ${a.name}`} key={a.id}>
          <h3>{a.name}{a.sku?" · "+a.sku:""}</h3>{details(a)}
        </section>)}
      </div>
      <div className="supply-mobile">{visible.map(a=><article key={a.id} className="commercial-card supply-suggestion-card">
        <div className="supply-suggestion-head"><label className="supply-select">{checkbox(a)}<span><strong>{a.name}</strong><small>{[a.sku,a.unit].filter(Boolean).join(" · ")}</small></span></label>
          <strong className="supply-suggested-provider">{a.best?.supplier??"Por definir"}</strong></div>
        <div className="supply-stat-grid"><div><small>Disponible</small><strong>{qty(a.available)} {a.unit}</strong></div>
          <div><small>Mínimo / máximo</small><strong>{qty(a.minimum)} / {qty(a.maximum)}</strong></div>
          <div><small>Cantidad sugerida</small><strong>{qty(a.target.suggested)} {a.unit}</strong></div></div>
        <div className="supply-commercial-summary">
          <div className="supply-guide-row"><span>Último proveedor y precio</span><strong>{a.last?`${a.last.supplier??"Sin proveedor"} · ${unitPrice(a.last.unit_cost,a.last.currency)}/${a.unit}`:"Sin compra registrada"}</strong></div>
          <div className="supply-guide-row"><span>Mejor precio por unidad</span><strong>{a.best?`${a.best.supplier} · ${unitPrice(asNumber(a.best.unit_cost),a.best.currency)}/${a.unit}`:"Pendiente"}</strong></div>
          <div className="supply-guide-row supply-estimated"><span>Importe estimado según sugerencia</span><strong>{a.estimatedAmount==null?"Pendiente":money(a.estimatedAmount,a.best?.currency)}</strong></div>
          {a.chosen.selected&&<div className="supply-guide-row"><span>Importe de compra configurado</span><strong>{money(a.amount,a.chosen.currency)}</strong></div>}
        </div>
        <details className="commercial-details" open={!!mobileExpanded[a.id]}
          onToggle={event=>{const open=event.currentTarget.open;setMobileExpanded(previous=>previous[a.id]===open?
            previous:{...previous,[a.id]:open});}}>
          <summary>Comparar y seleccionar compra</summary>{mobileExpanded[a.id]&&details(a)}
        </details>
      </article>)}</div>
      {!visible.length&&<p>No hay artículos para estos filtros.</p>}
      {chosen.length > 0 && <div className="purchase-selection-bar">
        <div><strong>{chosen.length} materiales seleccionados</strong><small>Estimado {summaryText(chosen,true)} · Compra configurada {summaryText(chosen)}</small>
          {estimatedPending(chosen)>0&&<small role="status">Presupuesto estimado incompleto · {estimatedPending(chosen)} sin precio</small>}</div>
        <AppButton className="secondary" onClick={()=>setProposal(true)}>Continuar a propuesta</AppButton>
      </div>}
    </>}
    {editingArticle&&editingValues&&<div className="supply-edit-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget){setEditingId("");setEditingValues(null);}}}>
      <section className="supply-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="supply-edit-title">
        <header><div><h3 id="supply-edit-title">Editar material de la propuesta</h3><small>{editingArticle.name}</small></div>
          <AppButton className="icon-only secondary" iconKey="action.cancel" aria-label="Cerrar" title="Cerrar" onClick={()=>{setEditingId("");setEditingValues(null);}} /></header>
        <div className="supply-edit-body">
          <div className="supply-provider-select"><label>Proveedor<SearchSelect value={editingValues.provider} onChange={event=>void changeProposalSupplier(event.target.value)}>
            <option value="">Seleccionar proveedor</option>{activeSuppliers.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
          </SearchSelect></label>
          {canManageCatalog&&<PurchaseSupplierPicker company={company} iconOnly onSupplier={async id=>{
            const fresh=await operation(company,"inventory");setNewSuppliers(fresh.suppliers??[]);await load();
            setEditingValues(value=>value?{...value,provider:id,offer:"",unit:editingArticle.unit_id??"",currency:data.currency,price:""}:value);
          }}/>}</div>
          <div className="supply-provider-select"><label>Presentación<SearchSelect value={editingValues.offer} onChange={event=>{
            const offer=editingArticle.offers.find(row=>row.id===event.target.value);
            setEditingValues(value=>value?{...value,offer:event.target.value,unit:offer?.unit_id??editingArticle.unit_id??"",
              price:offer?.amount==null?"":String(offer.amount),currency:offer?.currency??data.currency}:value);
          }}><option value="">Sin presentación</option>{editingArticle.offers.filter(row=>row.supplier_id===editingValues.provider).map(row=>
            <option key={row.id} value={row.id}>{row.presentation} · {row.quantity} {row.unit}</option>)}</SearchSelect></label>
          {canManageCatalog&&editingValues.provider&&editingArticle.kind==="material"&&<AppButton className="icon-only secondary" iconKey="action.add" aria-label="Crear presentación" title="Crear presentación" onClick={()=>{setOfferForm(!offerForm);setDialogError("");}}/>}</div>
          {offerForm&&<div className="supply-presentation-form"><strong>Nueva presentación</strong>
            <label>Nombre<input value={offerDraft.name} onChange={event=>setOfferDraft({...offerDraft,name:event.target.value})} placeholder="Ej. Botella 120 ml"/></label>
            <div><label>Unidad<SearchSelect value={offerDraft.unit} onChange={event=>setOfferDraft({...offerDraft,unit:event.target.value})}><option value="">Seleccionar</option>
              {units.filter(row=>row.dimension===editingArticle.base?.dimension).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</SearchSelect></label>
              <label>Contenido<input type="number" inputMode="decimal" min="0.00000001" step="any" value={offerDraft.quantity} onChange={event=>setOfferDraft({...offerDraft,quantity:event.target.value})}/></label></div>
            <AppButton className="secondary" disabled={state.busy} onClick={()=>void state.run(async()=>{
              try{await createPresentation();}catch(error){setDialogError(error instanceof Error?error.message:String(error));}
            })}>Asociar presentación</AppButton>
          </div>}
          <div className="supply-edit-grid"><label>Unidad de medida<SearchSelect disabled={!!editingValues.offer} value={editingValues.unit} onChange={event=>setEditingValues({...editingValues,unit:event.target.value})}>
            {units.filter(row=>row.dimension===editingArticle.base?.dimension).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</SearchSelect></label>
            <label>Moneda<SearchSelect value={editingValues.currency} onChange={event=>setEditingValues({...editingValues,currency:event.target.value,price:""})}>{[...new Set([data.currency,editingValues.currency,...editingArticle.offers.filter(row=>row.supplier_id===editingValues.provider).map(row=>row.currency)])].map(value=><option key={value}>{value}</option>)}</SearchSelect></label></div>
          <PurchaseAmounts quantity={editingValues.quantity} price={editingValues.price} discount={editingValues.discount} currency={editingValues.currency}
            quantityLabel={editingValues.offer?"Número de presentaciones":"Cantidad a comprar"} priceLabel={editingValues.offer?"Precio por presentación":"Precio unitario"}
            step={editingValues.offer||editingArticle.kind==="variant"?"1":"any"} quantityMinimum="0"
            onQuantity={value=>setEditingValues({...editingValues,quantity:value})} onPrice={value=>setEditingValues({...editingValues,price:value})}
            onDiscount={value=>setEditingValues({...editingValues,discount:value})}/>
          {dialogError&&<p role="status" className="supply-dialog-message">{dialogError}</p>}
          {editingValues.provider&&!editingValues.offer&&<small>La selección de este proveedor no tiene una presentación vinculada. Puedes asociarla arriba; no se asignó el precio del proveedor anterior.</small>}
        </div>
        <footer><AppButton className="secondary" onClick={()=>{setEditingId("");setEditingValues(null);}}>Cancelar</AppButton>
          <AppButton disabled={!editingValues.provider||!(Number(editingValues.quantity)>0)||Number(editingValues.discount)<0}
            onClick={()=>{update(editingArticle,editingValues);setEditingId("");setEditingValues(null);setOfferForm(false);setDialogError("");}}>Aceptar</AppButton></footer>
      </section>
    </div>}
  </section>;
}
