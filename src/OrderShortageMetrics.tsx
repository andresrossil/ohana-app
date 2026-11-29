import type { Row } from "./operations";
export const shortageNumber=(value:number|string)=>Number(value).toLocaleString("es-GT",{maximumFractionDigits:8});
export function OrderShortageMetrics({row,requestLabel="Demanda"}:{row:Row;requestLabel?:string}){
 return <dl className="shortage-metrics">
  {[[requestLabel,row.demand],["Disponible",row.available],["Faltante",row.shortage??Math.max(0,Number(row.demand)-Number(row.available))]].map(([label,value])=>
   <div key={label}><dt>{label}</dt><dd className={label==="Faltante"?"shortage-negative":undefined}>{shortageNumber(value)} {row.unit}</dd></div>)}
 </dl>;
}
