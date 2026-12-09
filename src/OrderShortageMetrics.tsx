import type { Row } from "./operations";
export const shortageNumber=(value:number|string)=>Number(value).toLocaleString("es-GT",{maximumFractionDigits:8});
export function OrderShortageMetrics({row,requestLabel="Demanda"}:{row:Row;requestLabel?:string}){
 return <dl className="shortage-metrics">
  {[
   [requestLabel,row.demand,""],
   ["Disponible",row.available,""],
   ["Proyectado",row.projected,"projected"],
   ["Faltante",row.shortage??Math.max(0,Number(row.demand)-Number(row.available)),"shortage"],
   ["En curación",Number(row.registered??0)+Number(row.theoretical??0),"curing"],
   ["Faltante final",row.after_curing,"after"],
  ].map(([label,value,tone])=>
   <div key={label}><dt>{label}</dt><dd className={(tone==="shortage"||(tone==="projected"&&Number(value)<0)||(tone==="after"&&Number(value)>0))?"shortage-negative":tone==="curing"&&Number(value)>0?"shortage-warning":undefined}
    data-tone={tone}>{shortageNumber(value)} {row.unit}</dd></div>)}
 </dl>;
}
