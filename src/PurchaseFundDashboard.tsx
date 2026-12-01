import { useEffect, useState, type ComponentProps } from "react";
import { request } from "./commerce";
import { money, operation, today, type Row } from "./operations";
import ResponsiveTable from "./ResponsiveTable";
import SearchSelect from "./SearchSelect";
import { AppButton, AppIcon } from "./AppIcon";
import DashboardReport from "./DashboardReport";
import { PurchaseFundImpact } from "./PurchaseFunds";

const periodLabels: Record<string,string> = {
  opening:"Saldo inicial", sales:"Distribuciones por ventas", capitalization:"Capitalizaciones",
  purchases:"Salidas por compras", expenses:"Gastos manuales", withdrawals:"Retiros",
  incoming:"Transferencias recibidas", outgoing:"Transferencias enviadas", reversals:"Reversiones y ajustes", closing:"Saldo final",
};
function FundReport(props: Omit<ComponentProps<typeof DashboardReport>, "open" | "toggle">) {
  const [open, setOpen] = useState(false);
  return <DashboardReport {...props} open={open} toggle={() => setOpen(value => !value)} />;
}

export default function PurchaseFundDashboard({company,onPurchases,onFunds,onMaterials}:{
  company:string; onPurchases:(id?:string)=>void; onFunds:()=>void; onMaterials:()=>void;
}) {
  const [criteria,setCriteria]=useState(()=>({from:today().slice(0,7)+"-01",to:today(),fund:""}));
  const [report,setReport]=useState<Row>();
  const [planning,setPlanning]=useState<number>();
  useEffect(()=>{
    let active=true;
    setPlanning(undefined);
    void operation(company,"purchase_plan").then((lines:Row[])=>{
      if(active)setPlanning(lines.filter(line=>!line.purchased&&!line.purchase_document_id).length);
    }).catch(()=>{});
    return()=>{active=false;};
  },[company]);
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
  const metrics = [
    ["Saldo actual de fondos", current, "module.funds"],
    ["Compras planificadas", money(report.pending_total,report.currency), "module.purchases"],
    ["Saldo proyectado", projected, "action.calculate"],
    ["Capital adicional requerido", deficit, "module.reports"],
  ];
  const materialsToReview = report.alerts.unclassified + report.alerts.missing_fund + report.alerts.inactive_fund;
  return <section className="dashboard-purchase-funds" aria-labelledby="purchase-funds-heading">
    <h2 className="dashboard-purchase-heading" id="purchase-funds-heading"><AppIcon name="module.funds"/>Compras y fondos</h2>
    <div className="dashboard-business">
      {metrics.map(([label,value,icon])=>
        <div className="dashboard-surface dashboard-business-card" key={label}>
          <h3><AppIcon name={icon}/>{label}</h3><strong>{value}</strong>
        </div>)}
    </div>
    {planning!=null&&planning>0&&<p className="muted">
      {planning} {planning===1?"línea":"líneas"} en planificación por convertir a borrador
    </p>}
    {report.invalid_count>0&&<div className="dashboard-surface dashboard-fund-alert" role="status">
      <AppIcon name="status.warning"/><span><strong>Proyección incompleta</strong>
      <small>{report.invalid_count} {report.invalid_count===1?"compra":"compras"} por revisar · {money(report.unassigned,report.currency)} por clasificar.</small></span>
    </div>}
    {!!report.funds.some((row:Row)=>Number(row.balance)<0)&&<div className="dashboard-surface dashboard-fund-alert">
      <AppIcon name="status.warning"/><strong>Fondos con saldo negativo</strong>
      <AppButton className="secondary" onClick={onFunds}>Ver fondos</AppButton>
    </div>}
    {materialsToReview>0&&<div className="dashboard-surface dashboard-fund-alert">
      <AppIcon name="status.warning"/><span><strong>Materiales por revisar</strong>
      <small>{materialsToReview} {materialsToReview===1?"material afectado":"materiales afectados"}</small></span>
      <AppButton className="secondary" onClick={onMaterials}>Ver materiales</AppButton>
    </div>}
    <FundReport id="fund-projection" title="Proyección por fondo" icon="module.funds">
      <PurchaseFundImpact rows={report.funds}/><AppButton className="secondary" onClick={onFunds}>Abrir Fondos</AppButton>
    </FundReport>
    <FundReport id="pending-purchases" title="Compras pendientes de recepción" icon="module.purchases" count={report.drafts.length}>
      <ResponsiveTable showAllMobileFields><thead><tr><th>Compra</th><th>Proveedor</th><th>Fecha</th><th>Importe</th><th>Fondos</th><th>Estado</th></tr></thead>
        <tbody>{report.drafts.map((row:Row)=><tr key={row.id}><td><button type="button" className="commercial-link" onClick={()=>onPurchases(row.id)}>#{row.number}</button></td>
          <td>{row.supplier||"—"}</td><td>{row.date}</td><td>{row.unavailable?"Por revisar":money(row.amount,row.currency)}</td>
          <td>{row.funds?.map((fund:Row)=>fund.fund_name).join(", ")||"Por clasificar"}</td><td>Borrador</td></tr>)}</tbody>
      </ResponsiveTable>
    </FundReport>
    <FundReport id="fund-period" title="Movimientos del período" icon="action.history">
      <div className="commercial-fields">
        <label>Desde<input type="date" value={criteria.from} onChange={event=>setCriteria({...criteria,from:event.target.value})}/></label>
        <label>Hasta<input type="date" value={criteria.to} onChange={event=>setCriteria({...criteria,to:event.target.value})}/></label>
        <label>Fondo<SearchSelect value={criteria.fund} onChange={event=>setCriteria({...criteria,fund:event.target.value})}>
          <option value="">Todos</option>{report.funds.map((row:Row)=><option key={row.id} value={row.id}>{row.fund_name} · {row.currency}</option>)}
        </SearchSelect></label>
      </div>
      {report.periods.map((period:Row)=><dl className="dashboard-fund-breakdown" key={period.currency}>{Object.entries(periodLabels).map(([key,label])=><div key={key}>
        <dt>{label}</dt><dd className={Number(period[key])<0?"fund-amount-negative":undefined}>{money(period[key],period.currency)}</dd>
      </div>)}</dl>)}
    </FundReport>
    <FundReport id="purchase-classification" title="Compras recibidas por clasificación" icon="module.reports">{report.classifications.map((row:Row)=><div className="dashboard-fund-category" key={row.classification}>
      <strong>{row.classification}</strong> · {money(row.amount,report.currency)}
      <div className="dashboard-progress"><progress aria-label={row.classification} max={classificationTotal||1} value={Number(row.amount)}/> {classificationTotal?Math.round(Number(row.amount)*100/classificationTotal):0}%</div>
      {row.documents.map((purchase:Row)=><button type="button" className="commercial-link" key={purchase.id} onClick={()=>onPurchases(purchase.id)}>#{purchase.number}</button>)}
    </div>)}</FundReport>
    <FundReport id="fund-capital" title="Capital aportado y fondos de ventas" icon="module.sales">{report.periods.map((period:Row)=>
      <dl className="dashboard-fund-breakdown" key={period.currency}>
        <div><dt>Ventas</dt><dd>{money(period.sales,period.currency)}</dd></div>
        <div><dt>Aportaciones</dt><dd>{money(period.owners,period.currency)}</dd></div>
        <div><dt>Reinversiones</dt><dd>{money(period.reinvested,period.currency)}</dd></div>
        <div><dt>Otros ingresos y ajustes</dt><dd>{money(Number(period.opening_adjustments)+Number(period.other_capital),period.currency)}</dd></div>
      </dl>)}</FundReport>
  </section>;
}
