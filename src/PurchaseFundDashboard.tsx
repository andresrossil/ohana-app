import PurchaseFundAssignment from "./PurchaseFundAssignment";
import { fundAmountTone, purchaseProjection } from "./purchase-fund-model";
import { useEffect, useState, type ComponentProps } from "react";
import { request } from "./commerce";
import { money, today, type Row } from "./operations";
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
  useEffect(() => { setReport(undefined); setAssignment(false); }, [company]);
  const [assignment, setAssignment] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error,setError]=useState(false);
  useEffect(()=>{
    let active=true;
    setError(false);
    if(criteria.from&&criteria.to&&criteria.from<=criteria.to)
      void request("purchase_fund_report",{p_company:company,p_criteria:criteria}).then(value=>{if(active)setReport(value);})
        .catch(()=>{if(active)setError(true);});
    return()=>{active=false;};
  },[company,criteria,revision]);
  if(error)return <p role="alert">No se pudo cargar Compras y fondos.</p>;
  if(!report)return <p role="status">Consultando Compras y fondos…</p>;
  const currencies=[...new Set<string>([report.currency,...report.funds.map((row:Row)=>row.currency)])];
  const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);
  const pending = cents(report.pending_total);
  const summaries = currencies.map(currency => {
    const funds = report.funds.filter((row: Row) => row.currency === currency);
    const balance = funds.reduce((sum: number, row: Row) => sum + cents(row.balance), 0);
    const deficit = funds.reduce((sum: number, row: Row) => sum + cents(row.deficit), 0);
    return { currency, balance, ...purchaseProjection(balance, currency === report.currency ? pending : 0, deficit) };
  });
  const estimated = Number(report.invalid_count) > 0 || Number(report.planning_unresolved) > 0;
  const unassigned = Number(report.unassigned_purchases ?? report.invalid_count ?? 0);
  const affected = Number(report.alerts.missing_fund) + Number(report.alerts.inactive_fund);
  const typesPending = Number(report.alerts.types_pending ?? 0);
  const classificationTotal=report.classifications.reduce((sum:number,row:Row)=>sum+Number(row.amount),0);
  const metrics = [
    { label: "Saldo actual de fondos", icon: "module.funds", values: summaries.map(row => ({
      currency: row.currency, amount: row.balance, tone: fundAmountTone(row.balance),
    })) },
    { label: "Compras planificadas", icon: "module.purchases", values: [{ currency: report.currency, amount: pending, tone: "neutral" }] },
    { label: "Saldo proyectado", icon: "action.calculate", values: summaries.map(row => ({
      currency: row.currency, amount: row.projected, tone: fundAmountTone(row.projected),
    })) },
    { label: "Capital adicional requerido", icon: "module.reports", values: summaries.map(row => ({
      currency: row.currency, amount: row.capital, tone: fundAmountTone(-row.capital, !estimated),
    })), estimate: estimated },
  ];
  const alertAction = <AppButton className="secondary" iconKey="module.settings" onClick={() => setAssignment(true)}>Asignación de fondos</AppButton>;
  return <section className="dashboard-purchase-funds" aria-labelledby="purchase-funds-heading">
    <h2 className="dashboard-purchase-heading" id="purchase-funds-heading"><AppIcon name="module.funds"/>Compras y fondos</h2>
    <div className="dashboard-business">
      {metrics.map(({label,values,icon,estimate}) =>
        <div className="dashboard-surface dashboard-business-card" key={label}>
          <h3><AppIcon name={icon}/>{label}</h3>
          <strong>{values.map(({currency,amount,tone}) =>
            <span key={currency} data-fund-tone={tone}>{money(amount / 100, currency)}</span>)}</strong>
          {estimate && <small data-fund-tone="warning">Estimado · proyección incompleta</small>}
        </div>)}
    </div>
    {report.planning_count > 0 && <p className="muted">
      {report.planning_count} {report.planning_count===1?"línea":"líneas"} en planificación por convertir a borrador
    </p>}
    {unassigned > 0 && <div className="dashboard-surface dashboard-fund-alert" role="status">
      <AppIcon name="status.warning"/><span><strong>Compras pendientes de asignación a fondos</strong>
      <small>{unassigned} {unassigned===1?"compra":"compras"} por revisar · {money(report.unassigned,report.currency)} conocidos por asignar.</small></span>
      {alertAction}
    </div>}
    {report.planning_unresolved > 0 && unassigned === 0 && <div className="dashboard-surface dashboard-fund-alert" role="status">
      <AppIcon name="status.warning"/><span><strong>Planificación pendiente de valorar</strong>
      <small>Completa los importes en la moneda de la empresa y revisa los fondos asignados.</small></span>
      <AppButton className="secondary" onClick={() => onPurchases()}>Ver compras</AppButton>
    </div>}
    {!!report.funds.some((row:Row)=>Number(row.balance)<0)&&<div className="dashboard-surface dashboard-fund-alert">
      <AppIcon name="status.warning"/><strong>Fondos con saldo negativo</strong>
      <AppButton className="secondary" onClick={onFunds}>Ver fondos</AppButton>
    </div>}
    {report.alerts.unclassified > 0 && <div className="dashboard-surface dashboard-fund-alert">
      <AppIcon name="status.warning"/><span><strong>Materiales sin clasificación</strong>
      <small>{report.alerts.unclassified} {report.alerts.unclassified===1?"material afectado":"materiales afectados"}</small></span>
      <AppButton className="secondary" onClick={onMaterials}>Ver materiales</AppButton>
    </div>}
    {typesPending > 0 && <div className="dashboard-surface dashboard-fund-alert">
      <AppIcon name="status.warning"/><span><strong>Clasificaciones sin fondo asociado</strong>
      <small>{typesPending} {typesPending===1?"clasificación pendiente":"clasificaciones pendientes"} · {affected} {affected===1?"material afectado":"materiales afectados"}</small></span>
      {alertAction}
    </div>}
    {assignment && <PurchaseFundAssignment key={company} company={company} onClose={() => setAssignment(false)}
      onSaved={() => setRevision(previous => previous + 1)} />}
    <FundReport id="fund-projection" title="Proyección por fondo" icon="module.funds">
      <PurchaseFundImpact rows={report.funds} estimated={estimated}/><AppButton className="secondary" onClick={onFunds}>Abrir Fondos</AppButton>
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
