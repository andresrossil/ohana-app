import { commercialOrderNumber } from "./sales-document-numbers";
import { adminDate } from "./admin-presentation";
import ResponsiveTable from "./ResponsiveTable";
import { Fragment, useState } from "react";
import { AppButton } from "./AppIcon";
import { SearchField } from "./PoolControls";
import { OrderShortageMetrics, shortageNumber as n } from "./OrderShortageMetrics";
import type { Row } from "./operations";
import { suggestedProductionLots, uniqueShortageVariants } from "./order-shortage-model";
import { ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import "./order-shortages.css";

const normalize=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
export function shortageTotals(rows:Row[]){
 const totals=new Map<string,number>();
 for(const row of rows)totals.set(row.unit,(totals.get(row.unit)??0)+Number(row.shortage));
 return [...totals].map(([unit,value])=>n(value)+" "+unit).join(" · ");
}
export default function PendingOrderShortages({rows,failed,stock,onOpen,embedded=false,companyId}:{embedded?:boolean;rows?:Row[];failed:boolean;stock?:Row[];onOpen:(id:string)=>void;companyId?:string}){
 const [query,setQuery]=useState("");
 const storageKey=`ohana:shortage-expansion:${companyId||"current"}`;
 const [expanded,setExpanded]=useState<Set<string>>(()=>{
   try{return new Set(JSON.parse(sessionStorage.getItem(storageKey)||"[]"));}catch{return new Set();}
 });
 const toggleExpanded=(id:string)=>setExpanded(old=>{
   const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);
   try{sessionStorage.setItem(storageKey,JSON.stringify([...next]));}catch{/* Storage is optional. */}
   return next;
 });
 const uniqueRows=rows?uniqueShortageVariants(rows):undefined;
 const visible=uniqueRows?.filter(row=>normalize(query.trim()).split(/\s+/).every(term=>normalize([row.product,row.sku,row.variant].join(" ")).includes(term)))??[];
 const unassigned=new Map(stock?.filter(row=>row.id.startsWith("unassigned-")).map(row=>[row.id,row])??[]);
 const curing=(row:Row)=>{
  const pending=unassigned.get("unassigned-"+row.product_id);
  return <div className="shortage-curing">
    {Number(row.registered)>0&&<span>{n(row.registered)} {row.unit} registradas</span>}
    {Number(row.theoretical)>0&&<span>{n(row.theoretical)} {row.unit} estimadas para la variante</span>}
    {pending&&<small>{pending.curing==null?"Cantidad pendiente":`${n(pending.curing)} ${row.unit} del producto`}{Number(pending.estimated)>0?` · ${n(pending.estimated)} estimadas`:""} · Variantes pendientes de asignación</small>}
    {!pending&&Number(row.registered)===0&&Number(row.theoretical)===0&&"—"}
  </div>;
 };
 const related=(row:Row)=><ul className="shortage-orders">{row.orders.map((order:Row)=><li key={order.id}>
   <div><strong>Pedido #{commercialOrderNumber(order)}</strong><small>{order.customer||"Cliente sin nombre"} · {adminDate(order.created_at)}</small></div>
   <span>{n(order.quantity)} {row.unit}</span>
   <AppButton className="icon-only secondary" aria-label={`Abrir pedido #${commercialOrderNumber(order)}`} title={`Abrir pedido #${commercialOrderNumber(order)}`}
     onClick={()=>onOpen(order.id)}><ExternalLink size={16} aria-hidden="true"/></AppButton>
 </li>)}</ul>;
 const lotSummary=(row:Row)=>{
   const lots=suggestedProductionLots(row.after_curing,row.yield_per_lot);
   return <div className="shortage-lot" data-tone={lots==null?"warning":lots===0?"quiet":"active"}>
     <strong>{lots==null?"Sin rendimiento configurado":`Lotes sugeridos: ${lots}`}</strong>
     {Number(row.yield_per_lot)>0&&<small>Rendimiento: {n(row.yield_per_lot)} ud/lote</small>}
   </div>;
 };
 return <section className={embedded?"pending-shortages pending-shortages-embedded":"dashboard-surface pending-shortages"} aria-labelledby={embedded?"dashboard-shortages-label":"pending-shortage-title"}>
  {!embedded&&<h2 id="pending-shortage-title">Faltantes por pedidos pendientes</h2>}
  {failed?<p role="status">No se pudieron consultar los faltantes.</p>:!uniqueRows?<p role="status">Consultando faltantes…</p>:uniqueRows.length===0?<p>No hay faltantes para atender los pedidos pendientes</p>:<>
    <div className="shortage-summary"><span>Variantes con faltantes <strong>{uniqueRows.length}</strong></span>
      <span>Faltante total <strong className="shortage-negative">{shortageTotals(uniqueRows)}</strong></span></div>
    <SearchField aria-label="Buscar faltantes" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Producto, SKU o variante"/>
    {visible.length===0?<p>No hay resultados para esta búsqueda.</p>:<>
    <div className="shortage-report-table shortage-desktop table-wrap"><ResponsiveTable sortable={false}>
      <thead><tr>{["Producto","SKU","Variante","Demanda","Disponible","Proyectado","Faltante","En curación","Faltante después de curación","Pedidos","Lotes sugeridos"].map(label=><th key={label}>{label}</th>)}</tr></thead>
      <tbody>{visible.map(row=><Fragment key={row.variant_id}><tr>
        <td><strong>{row.product}</strong></td><td>{row.sku||"—"}</td><td>{row.variant}</td>
        <td>{n(row.demand)} {row.unit}</td><td>{n(row.available)} {row.unit}</td><td>{n(row.projected)} {row.unit}</td>
        <td className="shortage-negative">{n(row.shortage)} {row.unit}</td><td>{curing(row)}</td><td>{n(row.after_curing)} {row.unit}</td>
        <td><button type="button" className="secondary shortage-order-toggle" aria-label={`Pedidos de ${row.product} · ${row.variant} (${row.orders.length})`} aria-expanded={expanded.has(row.variant_id)} onClick={()=>toggleExpanded(row.variant_id)}>{row.orders.length} {expanded.has(row.variant_id)?<ChevronUp size={15}/>:<ChevronDown size={15}/>}</button></td>
        <td>{lotSummary(row)}</td>
      </tr>{expanded.has(row.variant_id)&&<tr className="shortage-order-detail"><td colSpan={11}>{related(row)}</td></tr>}</Fragment>)}</tbody>
    </ResponsiveTable></div>
    <div className="shortage-mobile">{visible.map(row=><article className="pending-shortage-card" key={row.variant_id}>
      <header><strong>{row.product}</strong><small>{[row.sku,row.variant].filter(Boolean).join(" · ")}</small></header>
      <OrderShortageMetrics row={row}/>
      {unassigned.has("unassigned-"+row.product_id)&&<div className="shortage-unassigned">{curing(row)}</div>}
      <footer>{lotSummary(row)}<button type="button" className="shortage-order-toggle" aria-expanded={expanded.has(row.variant_id)}
        aria-controls={`shortage-orders-${row.variant_id}`} onClick={()=>toggleExpanded(row.variant_id)}>{row.orders.length} {row.orders.length===1?"pedido":"pedidos"} {expanded.has(row.variant_id)?<ChevronUp size={16}/>:<ChevronDown size={16}/>}</button></footer>
      {expanded.has(row.variant_id)&&<div id={`shortage-orders-${row.variant_id}`} className="shortage-order-detail">{related(row)}</div>}
    </article>)}</div>
    </>}
  </>}
 </section>;
}
