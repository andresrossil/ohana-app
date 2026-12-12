import { createPortal } from "react-dom";
import { useEffect, useState } from "react";
import { AppButton } from "./AppIcon";
import { request } from "./commerce";
import { type Row } from "./operations";
import ResponsiveTable from "./ResponsiveTable";
import SearchSelect from "./SearchSelect";

export const priceOrigins: Record<string,string> = {
  manual: "Actualización manual", quotation: "Cotización", receipt: "Compra recibida",
};
export function precisePrice(value: unknown, currency: string) {
  return value == null || value === "" ? "Sin precio" :
    new Intl.NumberFormat("es-GT", { style:"currency", currency, maximumFractionDigits:8 }).format(Number(value));
}

export default function PurchasePriceHistory({ company, material, name }: {
  company:string; material:string; name:string;
}) {
  const [open,setOpen]=useState(false);
  const [rows,setRows]=useState<Row[]>();
  const [error,setError]=useState("");
  const [filter,setFilter]=useState({supplier:"",presentation:"",date:"",origin:""});
  useEffect(()=>{
    if(!open)return;
    let active=true;
    setRows(undefined);
    setError("");
    request("purchase_price_history",{p_company:company,p_material:material})
      .then(rows=>{if(active)setRows(rows);})
      .catch(error=>{if(active)setError(error.message);});
    return()=>{active=false;};
  },[open,company,material]);
  const visible=rows?.filter(row=>(!filter.supplier||row.supplier_id===filter.supplier)&&
    (!filter.presentation||row.presentation_id===filter.presentation)&&(!filter.date||row.date===filter.date)&&
    (!filter.origin||row.origin===filter.origin));
  return <>
    <AppButton type="button" className="secondary" iconKey="action.history" onClick={()=>setOpen(true)}>Historial de precios</AppButton>
    {open&&createPortal(<div className="overlay purchase-price-overlay"><section className="modal commercial-dialog purchase-capture purchase-history-dialog" role="dialog" aria-modal="true"
      aria-label="Historial de precios" onKeyDown={event=>{if(event.key==="Escape"){event.stopPropagation();setOpen(false);}}}>
      <header className="commercial-header"><div><h2>Historial de precios</h2><p>{name}</p></div><AppButton type="button" className="secondary" aria-label="Cerrar" onClick={()=>setOpen(false)}>×</AppButton></header>
      <div className="commercial-body"><details className="commercial-details"><summary>Filtrar historial</summary><div className="commercial-fields">
        {(["supplier","presentation"] as const).map((field,index)=><label key={field}>{index?"Presentación":"Proveedor"}
          <SearchSelect value={filter[field]} onChange={event=>setFilter({...filter,[field]:event.target.value})}>
            <option value="">Todos</option>{[...new Map(rows?.filter(row=>row[field+"_id"]).map(row=>[row[field+"_id"],row[field]])).entries()]
              .map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </SearchSelect></label>)}
        <label>Fecha<input type="date" value={filter.date} onChange={event=>setFilter({...filter,date:event.target.value})}/></label>
        <label>Origen<SearchSelect value={filter.origin} onChange={event=>setFilter({...filter,origin:event.target.value})}>
          <option value="">Todos</option>{Object.entries(priceOrigins).map(([id,label])=><option key={id} value={id}>{label}</option>)}
        </SearchSelect></label>
      </div>
      </details>
      {error?<p role="alert">{error}</p>:!rows?<p role="status">Consultando precios…</p>:!visible?.length?<p>No hay registros para estos filtros.</p>:
        <div className="table-wrap"><ResponsiveTable mobileInitiallyExpanded={false}><thead><tr>
          {["Fecha","Proveedor","Presentación","Unidad","Precio anterior","Precio","Variación","Precio / UM base","Origen","Usuario","Referencia"].map(label=><th key={label}>{label}</th>)}
        </tr></thead><tbody>{visible.map(row=><tr key={row.id}>
          <td data-sort-value={row.date??""}>{row.date??"Sin fecha"}</td><td>{row.supplier??"—"}</td>
          <td>{row.presentation??"—"}</td><td>{row.unit}</td>
          <td data-sort-value={row.previous_amount}>{precisePrice(row.previous_amount,row.currency)}</td>
          <td data-sort-value={row.amount}>{precisePrice(row.amount,row.currency)}</td>
          <td data-sort-value={row.price_variation}>{row.price_variation==null?"—":`${Number(row.price_variation)>0?"+":""}${precisePrice(row.price_variation,row.currency)}`}</td>
          <td data-sort-value={row.unit_price}>{precisePrice(row.unit_price,row.currency)}</td>
          <td>{priceOrigins[row.origin]}{row.cancelled?" · Anulada":""}</td><td>{row.actor??"—"}</td><td>{row.reference??"—"}</td>
        </tr>)}</tbody></ResponsiveTable></div>}
      </div>
    </section></div>,document.querySelector(".chrome-shell") ?? document.body)}
  </>;
}
