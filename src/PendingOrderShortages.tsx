import ResponsiveTable from "./ResponsiveTable";
import { Fragment, useState } from "react";
import { AppButton } from "./AppIcon";
import { SearchField } from "./PoolControls";
import { OrderShortageMetrics, shortageNumber as n } from "./OrderShortageMetrics";
import type { Row } from "./operations";
import "./order-shortages.css";

const normalize=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
const date=new Intl.DateTimeFormat("es-GT",{dateStyle:"short",timeZone:"America/Guatemala"});
export function shortageTotals(rows:Row[]){
 const totals=new Map<string,number>();
 for(const row of rows)totals.set(row.unit,(totals.get(row.unit)??0)+Number(row.shortage));
 return [...totals].map(([unit,value])=>n(value)+" "+unit).join(" · ");
}
export default function PendingOrderShortages({rows,failed,stock,onOpen,embedded=false}:{embedded?:boolean;rows?:Row[];failed:boolean;stock?:Row[];onOpen:(id:string)=>void}){
 const [query,setQuery]=useState("");
 const [expanded,setExpanded]=useState<Set<string>>(new Set());
 const visible=rows?.filter(row=>normalize(query.trim()).split(/\s+/).every(term=>normalize([row.product,row.sku,row.variant].join(" ")).includes(term)))??[];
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
   <AppButton className="secondary" iconKey="action.expand" onClick={()=>onOpen(order.id)}>Pedido #{order.number}</AppButton>
   <span>{date.format(new Date(order.created_at))} · {order.customer||"Cliente sin nombre"} · {n(order.quantity)} {row.unit}</span>
 </li>)}</ul>;
 return <section className={embedded?"pending-shortages pending-shortages-embedded":"dashboard-surface pending-shortages"} aria-labelledby={embedded?"dashboard-shortages-label":"pending-shortage-title"}>
  {!embedded&&<h2 id="pending-shortage-title">Faltantes por pedidos pendientes</h2>}
  {failed?<p role="status">No se pudieron consultar los faltantes.</p>:!rows?<p role="status">Consultando faltantes…</p>:rows.length===0?<p>No hay faltantes para atender los pedidos pendientes</p>:<>
    <div className="shortage-summary"><span>Variantes con faltantes <strong>{rows.length}</strong></span>
      <span>Faltante total <strong className="shortage-negative">{shortageTotals(rows)}</strong></span></div>
    <SearchField aria-label="Buscar faltantes" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Producto, SKU o variante"/>
    {visible.length===0?<p>No hay resultados para esta búsqueda.</p>:<>
    <div className={embedded ? "shortage-report-table table-wrap" : "shortage-desktop table-wrap"}><ResponsiveTable sortable={false} mobileTable={embedded}>
      <thead><tr>{["Producto","SKU","Variante","Demanda","Disponible","Proyectado","Faltante","En curación","Faltante después de curación","Pedidos"].map(label=><th key={label}>{label}</th>)}</tr></thead>
      <tbody>{visible.map(row=><Fragment key={row.variant_id}><tr>
        <td><strong>{row.product}</strong></td><td>{row.sku||"—"}</td><td>{row.variant}</td>
        <td>{n(row.demand)} {row.unit}</td><td>{n(row.available)} {row.unit}</td><td>{n(row.projected)} {row.unit}</td>
        <td className="shortage-negative">{n(row.shortage)} {row.unit}</td><td>{curing(row)}</td><td>{n(row.after_curing)} {row.unit}</td>
        <td><button type="button" className="secondary" aria-label={`Pedidos de ${row.product} · ${row.variant} (${row.orders.length})`} aria-expanded={expanded.has(row.variant_id)} onClick={()=>setExpanded(old=>{
          const next=new Set(old);if(next.has(row.variant_id))next.delete(row.variant_id);else next.add(row.variant_id);return next;
        })}>{row.orders.length} ▾</button></td>
      </tr>{expanded.has(row.variant_id)&&<tr><td colSpan={10}>{related(row)}</td></tr>}</Fragment>)}</tbody>
    </ResponsiveTable></div>
    {!embedded && <div className="shortage-mobile">{visible.map(row=><article className="shortage-card" key={row.variant_id}>
      <strong>{row.product}</strong><small>{[row.sku,row.variant].filter(Boolean).join(" · ")}</small>
      <OrderShortageMetrics row={row}/>
      {(Number(row.registered)>0||Number(row.theoretical)>0||unassigned.has("unassigned-"+row.product_id))&&<div>
        {curing(row)}<small>Faltante después de curación · {n(row.after_curing)} {row.unit}</small>
      </div>}
      <details><summary>{row.orders.length} {row.orders.length===1?"pedido relacionado":"pedidos relacionados"}</summary>{related(row)}</details>
    </article>)}</div>}
    </>}
  </>}
 </section>;
}
