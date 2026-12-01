import { useEffect, useState } from "react";
import { request } from "./commerce";
import { money, today, type Row } from "./operations";
import ResponsiveTable from "./ResponsiveTable";
import SearchSelect from "./SearchSelect";
import { AppButton } from "./AppIcon";
import { PurchaseFundImpact } from "./PurchaseFunds";

const periodLabels: Record<string,string> = {
  opening:"Saldo inicial", sales:"Distribuciones por ventas", capitalization:"Capitalizaciones",
  purchases:"Salidas por compras", expenses:"Gastos manuales", withdrawals:"Retiros",
  incoming:"Transferencias recibidas", outgoing:"Transferencias enviadas", reversals:"Reversiones y ajustes", closing:"Saldo final",
};
export default function PurchaseFundDashboard({company,onPurchases,onFunds,onMaterials}:{
  company:string; onPurchases:(id?:string)=>void; onFunds:()=>void; onMaterials:()=>void;
}) {
  const [criteria,setCriteria]=useState(()=>({from:today().slice(0,7)+"-01",to:today(),fund:""}));
  const [report,setReport]=useState<Row>();
  const [error,setError]=useState(false);
  useEffect(()=>{
    let active=true;
    setError(false);
    if(criteria.from&&criteria.to&&criteria.from<=criteria.to)
      void request("purchase_fund_report",{p_company:company,p_criteria:criteria}).then(value=>{if(active)setReport(value);})
        .catch(()=>{if(active)setError(true);});
    return()=>{active=false;};
  },[company,criteria]);
  if(error)return <p role="alert">No se pudo cargar Compras y fondos.</p>;
  if(!report)return <p role="status">Consultando Compras y fondos…</p>;
  const currencies=[...new Set<string>([report.currency,...report.funds.map((row:Row)=>row.currency)])];
  const total=(field:string,currency:string)=>report.funds.filter((row:Row)=>row.currency===currency)
    .reduce((sum:number,row:Row)=>sum+Number(row[field]),0);
  const current=currencies.map(currency=>money(total("balance",currency),currency)).join(" · ");
  const projected=currencies.map(currency=>money(total("balance",currency)-(currency===report.currency?Number(report.pending_total):0),currency)).join(" · ");
  const deficit=currencies.map(currency=>money(total("deficit",currency),currency)).join(" · ");
  const classificationTotal=report.classifications.reduce((sum:number,row:Row)=>sum+Number(row.amount),0);
  return <section className="dashboard-surface">
    <div className="dashboard-metrics">
      {[["Saldo actual de fondos",current],["Compras planificadas",money(report.pending_total,report.currency)],
        ["Saldo proyectado",projected],["Capital adicional requerido",deficit]].map(([label,value])=>
        <div className="dashboard-metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}
    </div>
    {report.invalid_count>0&&<p role="status">Proyección incompleta · {report.invalid_count} compras por revisar · {money(report.unassigned,report.currency)} por clasificar.</p>}
    <div className="actions">
      {!!report.funds.some((row:Row)=>Number(row.balance)<0)&&<AppButton className="secondary" onClick={onFunds}>Fondos con saldo negativo</AppButton>}
      {report.alerts.unclassified+report.alerts.missing_fund+report.alerts.inactive_fund>0&&<AppButton className="secondary" onClick={onMaterials}>
        Materiales por revisar · {report.alerts.unclassified+report.alerts.missing_fund+report.alerts.inactive_fund}
      </AppButton>}
    </div>
    <details><summary>Proyección por fondo</summary><PurchaseFundImpact rows={report.funds}/><AppButton className="secondary" onClick={onFunds}>Abrir Fondos</AppButton></details>
    <details><summary>Compras pendientes de recepción · {report.drafts.length}</summary>
      <ResponsiveTable showAllMobileFields><thead><tr><th>Compra</th><th>Proveedor</th><th>Fecha</th><th>Importe</th><th>Fondos</th><th>Estado</th></tr></thead>
        <tbody>{report.drafts.map((row:Row)=><tr key={row.id}><td><button type="button" className="commercial-link" onClick={()=>onPurchases(row.id)}>#{row.number}</button></td>
          <td>{row.supplier||"—"}</td><td>{row.date}</td><td>{row.unavailable?"Por revisar":money(row.amount,row.currency)}</td>
          <td>{row.funds?.map((fund:Row)=>fund.fund_name).join(", ")||"Por clasificar"}</td><td>Borrador</td></tr>)}</tbody>
      </ResponsiveTable>
    </details>
    <details><summary>Movimientos del período</summary>
      <div className="commercial-fields">
        <label>Desde<input type="date" value={criteria.from} onChange={event=>setCriteria({...criteria,from:event.target.value})}/></label>
        <label>Hasta<input type="date" value={criteria.to} onChange={event=>setCriteria({...criteria,to:event.target.value})}/></label>
        <label>Fondo<SearchSelect value={criteria.fund} onChange={event=>setCriteria({...criteria,fund:event.target.value})}>
          <option value="">Todos</option>{report.funds.map((row:Row)=><option key={row.id} value={row.id}>{row.fund_name} · {row.currency}</option>)}
        </SearchSelect></label>
      </div>
      {report.periods.map((period:Row)=><dl key={period.currency}>{Object.entries(periodLabels).map(([key,label])=><div key={key}>
        <dt>{label}</dt><dd className={Number(period[key])<0?"fund-amount-negative":undefined}>{money(period[key],period.currency)}</dd>
      </div>)}</dl>)}
    </details>
    <details><summary>Compras recibidas por clasificación</summary>{report.classifications.map((row:Row)=><div key={row.classification}>
      <strong>{row.classification}</strong> · {money(row.amount,report.currency)}
      <div><meter min={0} max={classificationTotal||1} value={Number(row.amount)}/> {classificationTotal?Math.round(Number(row.amount)*100/classificationTotal):0}%</div>
      {row.documents.map((purchase:Row)=><button type="button" className="commercial-link" key={purchase.id} onClick={()=>onPurchases(purchase.id)}>#{purchase.number}</button>)}
    </div>)}</details>
    <details><summary>Capital aportado y fondos de ventas</summary>{report.periods.map((period:Row)=><p key={period.currency}>
      Ventas {money(period.sales,period.currency)} · Aportaciones {money(period.owners,period.currency)} ·
      Reinversiones {money(period.reinvested,period.currency)} · Otros ingresos y ajustes {money(Number(period.opening_adjustments)+Number(period.other_capital),period.currency)}
    </p>)}</details>
  </section>;
}
