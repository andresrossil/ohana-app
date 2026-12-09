import { adminMoney as money } from "./admin-presentation";
import { salesProjection, type SalesMonthRange } from "./dashboard-sales-model";
import { AdminTabs } from "./AdminLayout";
import PurchaseFundDashboard from "./PurchaseFundDashboard";
import DashboardPanel from "./DashboardReport";
import PendingOrderShortages, { shortageTotals } from "./PendingOrderShortages";
import type { Row } from "./operations";
import { DISCLOSURE_INITIALLY_OPEN } from "./disclosure-default";
import { useEffect, useState, type ReactNode } from "react";
import { Bell, ChevronRight } from "lucide-react";
import { supabase } from "./client";

import ResponsiveTable from "./ResponsiveTable";
import { AppButton, AppIcon } from "./AppIcon";
import { IconDetails, SearchField } from "./PoolControls";
import { settlementNumber } from "./courier-account";
import { lotCode } from "./BatchTrace";
import { curingCount, summarizeCuringProducts, useCuringProduction } from "./CuringProduction";
import { uniqueShortageVariants } from "./order-shortage-model";
import "./dashboard.css";

type Quantity = number | string;
type Stock = { id: string; product: string; variant: string; available: Quantity;
  curing?: Quantity | null; estimated?: Quantity; unknown_lots?: number; general_price?: Quantity | null };
type Material = { id: string; sku: string | null; name: string; unit: string | null; minimum: Quantity; available: Quantity };
type DashboardData = Record<string, unknown> & {
  sales_current?: Quantity; sales_previous?: Quantity; sales_pending_total?: Quantity; sales_pending_count?: number;
  sales_month_from?: string; sales_month_to?: string;
  available_products?: Stock[];
  pending_settlements?: { id: string; number: number; date: string; courier: string; state: string; remaining: Quantity }[];
  suggested_production?: { id: string; name: string; minimum: Quantity; available: Quantity; suggested: Quantity }[];
  reorder_materials?: Material[];
  price_list?: string | null;
  preparation_pending?: number; payments_pending?: number; settlement_drafts?: number; settlement_open?: number; suppliers?: number; customers?: number; drafts?: number; invoices?: number; active_customers?: number; reorder?: number;
};
const dashboardTabs=["Resumen","Ventas","Inventario","Producción","Compras y fondos"] as const;
type Tab=typeof dashboardTabs[number];
type Panel = "shortages" | "stock" | "settlements" | "reorder" | "curing" | "in-progress";
const reportTab:Record<Panel,Tab>={shortages:"Inventario",stock:"Inventario",reorder:"Inventario",settlements:"Ventas",curing:"Producción","in-progress":"Producción"};
type Props = {
  onPurchases?: (id?:string)=>void;
  onFunds?: ()=>void;
  onMaterials?: ()=>void;
  onSalesPending?: (filter: string, month?: SalesMonthRange) => void;
  company: string; currency: string; companyName?: string; corporationName?: string;
  materials?: number; products?: number; catalogRead?: boolean;
  onOpenSettlement?: (id: string) => void;
  onProduction?: (id?: string, ready?: boolean) => void;
  onPreparation?:()=>void;
  onSettlements?:()=>void;
  onDrafts?: () => void;
  onOpenShortageOrder?: (id:string)=>void;
};
const order = new Intl.Collator("es-GT", { sensitivity: "base", numeric: true });
const month = new Intl.DateTimeFormat("es-GT", { month: "long", year: "numeric", timeZone: "America/Guatemala" });
const number = (value: Quantity | null | undefined) =>
  value == null ? "—" : Number(value).toLocaleString("es-GT", { maximumFractionDigits: 2 });
const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");
const matches = (query: string, ...fields: (string | null | undefined)[]) => {
  const searchable = normalize(fields.filter(Boolean).join(" "));
  return normalize(query.trim()).split(/\s+/).every(term => searchable.includes(term));
};
const dateLabel = (date: string | null) => date?.split("-").reverse().join("/") || "—";

function Metric({ label, value, note, tone, onClick }: { label: string; value: string; note?: string; tone?: string; onClick?: () => void }) {
  const content = <><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</>;
  return onClick
    ? <button type="button" className="dashboard-metric dashboard-sales-link" data-tone={tone} onClick={onClick}>{content}</button>
    : <div className="dashboard-metric" data-tone={tone}>{content}</div>;
}
function SectionHeading({ icon, children }: { icon: string; children: ReactNode }) {
  return <h2 className="dashboard-section-heading"><AppIcon name={icon} />{children}</h2>;
}
function Pending({ label, count, icon, onClick }: { label: string; count: number; icon: string; onClick?: () => void }) {
  const inside = <><AppIcon name={icon} /><span>{label}</span><strong>{count}</strong>{onClick && <ChevronRight size={16} aria-hidden="true" />}</>;
  return onClick ? <button type="button" className="dashboard-pending" data-pending={count > 0} onClick={onClick}>{inside}</button>
    : <div className="dashboard-pending" data-pending={count > 0}>{inside}</div>;
}
function BusinessCard({ icon, label, count, children }: { icon: string; label: string; count?: number; children?: ReactNode }) {
  return <article className="dashboard-surface dashboard-business-card">
    <h3><AppIcon name={icon} />{label}</h3><strong>{number(count)}</strong>{children}
  </article>;
}

export default function Dashboard({ company, currency, companyName, corporationName, materials, products,
  catalogRead, onPurchases,onFunds,onMaterials, onOpenSettlement, onProduction, onDrafts, onSalesPending, onOpenShortageOrder, onPreparation, onSettlements }: Props) {
  const tabs=onPurchases&&onFunds&&onMaterials?dashboardTabs:dashboardTabs.slice(0,4);
  const [data, setData] = useState<DashboardData>();
  const [shortages,setShortages]=useState<Row[]>();
  const [shortagesFailed,setShortagesFailed]=useState(false);
  const showShortages=!!onOpenShortageOrder;
  const [failed, setFailed] = useState(false);
  const [skus, setSkus] = useState<Record<string, string>>({});
  const shortageReturnKey=`ohana:dashboard-shortage-return:${company}`;
  let shortageReturnOnLoad:{tab?:string;scrollTop?:number}|null=null;
  try{shortageReturnOnLoad=JSON.parse(sessionStorage.getItem(shortageReturnKey)||"null");}catch{/* Optional return state. */}
  const [tab,setTab]=useState<Tab>(()=>{
    return shortageReturnOnLoad?.tab==="Inventario"?"Inventario":"Resumen";
  });
  const [opens, setOpens] = useState<Partial<Record<Panel, boolean>>>(()=>shortageReturnOnLoad?.tab==="Inventario"?{shortages:true}:{});
  const [stockQuery, setStockQuery] = useState("");
  const [materialQuery, setMaterialQuery] = useState("");
  const [curingQuery, setCuringQuery] = useState("");
  const [lotGroupOpens, setLotGroupOpens] = useState<Record<string, boolean>>({});
  const { batches, inProgress, error: curingError, date } = useCuringProduction(onProduction ? company : null);
  useEffect(()=>{
    const saved=shortageReturnOnLoad;
    if(!saved)return;
    sessionStorage.removeItem(shortageReturnKey);
    const first=requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(saved?.scrollTop!=null&&document.scrollingElement)document.scrollingElement.scrollTop=saved.scrollTop;
    }));
    return()=>cancelAnimationFrame(first);
  },[company]);
  useEffect(() => {
    let active = true;
    let latest = 0;
    async function load() {
      const sequence = ++latest;
      const [{data,error},report]=await Promise.all([
        supabase.rpc("company_dashboard",{p_company:company}),
        showShortages?supabase.rpc("pending_order_shortages",{p_company:company}):null,
      ]);
      if (active && sequence === latest) {
        setFailed(Boolean(error));
        setData(error ? undefined : data);
        setShortages(report?.error?undefined:uniqueShortageVariants(report?.data??[]));
        setShortagesFailed(!!report?.error);
      }
    }
    void load();
    window.addEventListener("focus", load);
    return () => { active = false; window.removeEventListener("focus", load); };
  }, [company,showShortages]);

  useEffect(() => {
    if (!catalogRead || !data?.available_products?.length) return;
    const ids = data.available_products.filter(row => !row.id.startsWith("unassigned-")).map(row => row.id);
    if (!ids.length) return;
    let active = true;
    async function loadSkus() {
      const pages = await Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
        supabase.from("product_variants").select("id,sku").eq("company_id", company).in("id", ids.slice(i * 100, (i + 1) * 100))));
      if (active) setSkus(Object.fromEntries(pages.flatMap(result =>
        (result.data ?? []).map(row => [row.id, row.sku]))));
    }
    void loadSkus();
    return () => { active = false; };
  }, [company, catalogRead, data?.available_products]);

  const stock = (data?.available_products ?? []).filter(row => matches(stockQuery, row.product, row.variant, skus[row.id]))
    .sort((a, b) => order.compare(a.product, b.product) || order.compare(a.variant, b.variant) || a.id.localeCompare(b.id));
  const reorder = (data?.reorder_materials ?? []).filter(row => matches(materialQuery, row.name, row.sku))
    .sort((a, b) => order.compare(a.name, b.name) || order.compare(a.sku || "", b.sku || ""));
  const curing = curingError ? [] : batches ?? [];
  const groups = summarizeCuringProducts(curing, true).filter(([, row]) => matches(curingQuery, row.name))
    .sort(([, a], [, b]) => order.compare(a.name, b.name) || (a.availableOn ?? "9999").localeCompare(b.availableOn ?? "9999"));
  const ready = curing.filter(batch => batch.available_on && batch.available_on <= date).length;
  const low = data?.reorder_materials?.length ?? data?.reorder;
  const settlements = data?.pending_settlements;
  const tally = (value: Quantity, unit?: string | null) => [number(value), unit].filter(Boolean).join(" ");
  const cash = (value: Quantity) => money(value, currency);
  const amount = (key: string) => data?.[key] == null ? "—" : cash(Number(data[key]));
  const missing = (key: string) => Number(data?.[key]) > 0 ? `Valor parcial · ${number(Number(data?.[key]))} sin precio o costo` : undefined;
  const salesMonth = data?.sales_month_from && data.sales_month_to
    ? { from: data.sales_month_from, to: data.sales_month_to, report_currency: currency }
    : undefined;
  const projection = data?.sales_pending_total == null ? undefined
    : salesProjection(Number(data.sales_current), Number(data.sales_pending_total), Number(data.sales_previous));
  const salesLink = (filter: string) => salesMonth && onSalesPending
    ? () => onSalesPending(filter, salesMonth) : undefined;
  const changeTone = (difference: number) => difference > 0 ? "gain" : difference < 0 ? "loss" : "quiet";
  const percent = (value: number | null) => value === null ? "Sin base comparativa"
    : value.toLocaleString("es-GT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " %";
  const toggle = (id: Panel) => setOpens(current => ({ ...current, [id]: !current[id] }));
  const openShortageOrder=(id:string)=>{
    try{sessionStorage.setItem(shortageReturnKey,JSON.stringify({tab:"Inventario",scrollTop:document.scrollingElement?.scrollTop??window.scrollY}));}catch{/* Optional return state. */}
    onOpenShortageOrder?.(id);
  };
  const selectTab=(next:Tab)=>{
    if(next===tab)return;
    setTab(next);
    requestAnimationFrame(()=>{
      const nav=document.getElementById("dashboard-tabs");
      if(nav&&nav.getBoundingClientRect().top<=parseFloat(getComputedStyle(nav).top)+1){
        document.getElementById("dashboard-start")?.scrollIntoView({block:"start"});
      }
    });
  };
  const reveal = (id: Panel) => {
    setTab(reportTab[id]);
    setOpens(current => ({ ...current, [id]: true }));
    requestAnimationFrame(() => document.getElementById(`dashboard-${id}`)?.scrollIntoView({ block: "start" }));
  };
  const hasReorder = low != null || !!data?.suggested_production?.length;
  const alertItems=[
    {label:"Productos con faltantes",count:shortages?new Set(shortages.map(row=>row.product_id)).size:undefined,icon:"status.error",tone:"risk",action:()=>reveal("shortages")},
    {label:"Materiales bajo mínimo",count:low,icon:"status.warning",tone:"warning",action:()=>reveal("reorder")},
    {label:"Pedidos por confirmar",count:data?.drafts,icon:"module.sales",action:onDrafts},
    {label:"Facturas por preparar",count:data?.preparation_pending,icon:"module.sales",action:onPreparation},
    {label:"Facturas por cobrar",count:data?.payments_pending,icon:"module.sales",action:onSalesPending&&(()=>onSalesPending("to_pay"))},
    {label:"Lotes listos para liberar",count:onProduction&&batches!==null?ready:undefined,icon:"status.success",tone:"ready",action:()=>onProduction?.(undefined,true)},
    {label:"Liquidaciones en borrador",count:data?.settlement_drafts,icon:"module.settlements",action:onSettlements},
    {label:"Liquidaciones por finalizar",count:data?.settlement_open,icon:"module.settlements",action:onSettlements},
  ].filter(item=>item.count!=null);
  const renderAlerts=(items:typeof alertItems)=>items.map(item=><div key={item.label} data-alert-tone={item.count?item.tone:undefined}>
    <Pending label={item.label} icon={item.icon} count={item.count!} onClick={item.action}/>
  </div>);
  const zeroAlerts=alertItems.filter(item=>item.count===0);
  const salesAlerts=alertItems.filter(item=>item.icon==="module.sales"||item.icon==="module.settlements");
  return <div className="ohana-home" id="dashboard-start">
    <header className="dashboard-welcome">
      {corporationName && <span>{corporationName}</span>}
      <h1>Inicio</h1>
      {companyName&&<p><strong>{companyName}</strong></p>}
    </header>
    <AdminTabs id="dashboard" panelPrefix="dashboard-tabpanel" label="Secciones de Inicio"
      items={tabs} selected={tabs.indexOf(tab)} onSelect={index=>selectTab(tabs[index])} />
    {failed && <p className="error" role="alert">No se pudieron cargar los indicadores del dashboard.</p>}
    {!data && !failed && <p role="status">Cargando indicadores…</p>}
    <div className="dashboard-tabpanel" role="tabpanel" id="dashboard-tabpanel-0" aria-labelledby="dashboard-tab-0" hidden={tab!=="Resumen"}>
      {data?.sales_current!=null&&<section className="dashboard-surface dashboard-headline-metrics">
        <Metric label="Ventas del mes" value={amount("sales_current")}/>
        <Metric label="Facturas emitidas" value={number(data.invoices)}/>
        <Metric label="Clientes activos" value={number(data.active_customers)}/>
        <Metric label="Promedio por factura" value={amount("drop_size")}/>
      </section>}
      <section className="dashboard-surface dashboard-alerts">
        <SectionHeading icon="status.warning">Pendientes y alertas</SectionHeading>
        <div className="dashboard-pending-list">{renderAlerts(alertItems.filter(item=>item.count!==0))}</div>
        {!!zeroAlerts.length&&<details className="dashboard-zero-alerts"><summary>Sin pendientes ({zeroAlerts.length})</summary>
          <div className="dashboard-pending-list">{renderAlerts(zeroAlerts)}</div></details>}
        {!alertItems.length&&data&&<p>Sin indicadores disponibles.</p>}
      </section>
    {(materials != null || products != null || data?.customers != null || data?.suppliers != null) && <section>
      <SectionHeading icon="module.inventory">Resumen del negocio</SectionHeading>
      <div className="dashboard-business">
        {materials != null && <BusinessCard icon="module.materials" label="Materiales" count={materials}>
          <Metric label="Valor de inventario" value={amount("material_value")} note={missing("material_missing")} />
        </BusinessCard>}
        {products != null && <BusinessCard icon="module.products" label="Productos" count={products}>
          <Metric label="Valor de productos" value={data?.price_list ? amount("product_value") : "—"}
            note={data?.price_list ? [`Lista ${data.price_list}`, missing("product_missing")].filter(Boolean).join(" · ")
              : data?.product_value != null ? "Sin lista General activa" : undefined} />
        </BusinessCard>}
        {data?.customers != null && <BusinessCard icon="module.customers" label="Clientes" count={data.customers} />}
        {data?.suppliers != null && <BusinessCard icon="module.suppliers" label="Proveedores" count={data.suppliers} />}
      </div>
    </section>}
    </div>
    <div className="dashboard-tabpanel" role="tabpanel" id="dashboard-tabpanel-1" aria-labelledby="dashboard-tab-1" hidden={tab!=="Ventas"}>
      {data?.sales_current != null && <section className="dashboard-surface dashboard-sales">
        <SectionHeading icon="module.sales">Ventas y proyección comercial</SectionHeading>
        <p className="dashboard-sales-period">{month.format(salesMonth ? new Date(salesMonth.from + "T12:00:00Z") : new Date())}</p>
        <div className="dashboard-values dashboard-values-two dashboard-sales-documents">
          <Metric label="Ventas facturadas" value={amount("sales_current")}
            note={`${number(data.invoices)} ${data.invoices === 1 ? "factura" : "facturas"}`} onClick={salesLink("invoices")} />
          <Metric label="Pedidos pendientes" value={amount("sales_pending_total")} tone="pending"
            note={data.sales_pending_count == null ? undefined : `${number(data.sales_pending_count)} ${data.sales_pending_count === 1 ? "pedido" : "pedidos"}`}
            onClick={salesLink("draft")} />
        </div>
        <div className="dashboard-sales-main"><Metric label="Ventas proyectadas" value={projection ? cash(projection.projected) : "—"} /></div>
        <p className="dashboard-sales-prior">Ventas del mes anterior <strong>{amount("sales_previous")}</strong></p>
        {projection && <div className="dashboard-values dashboard-values-two dashboard-sales-variations">
          <Metric label="Variación real" value={percent(projection.actual.percentage)}
            note={cash(projection.actual.difference)} tone={changeTone(projection.actual.difference)} />
          <Metric label="Variación proyectada" value={percent(projection.forecast.percentage)}
            note={cash(projection.forecast.difference)} tone={changeTone(projection.forecast.difference)} />
        </div>}
        <div className="dashboard-values dashboard-values-three dashboard-sales-totals">
          <Metric label="Facturas" value={number(data.invoices)} />
          <Metric label="Clientes activos" value={number(data.active_customers)} />
          <Metric label="Promedio por factura" value={amount("drop_size")} />
        </div>
      </section>}
      {!!salesAlerts.length&&<section className="dashboard-surface dashboard-alerts"><SectionHeading icon="status.pending">Seguimiento de ventas</SectionHeading>
        <div className="dashboard-pending-list">{renderAlerts(salesAlerts)}</div></section>}
    {settlements && <DashboardPanel id="settlements" title="Liquidaciones pendientes" icon="module.settlements"
      count={settlements.length} open={!!opens.settlements} toggle={() => toggle("settlements")}>
      {settlements.length ? <ul className="dashboard-records">{settlements.map(row => <li className="dashboard-record dashboard-settlement" key={row.id}>
        <div className="dashboard-record-name"><strong>{settlementNumber(row.number)} · {row.courier}</strong>
          <small>{dateLabel(row.date)} · {row.state === "draft" ? "Borrador" : row.state === "partial" ? "Pago parcial" : "Pendiente"}</small>
        </div>
        <Metric label="Saldo pendiente" value={cash(Math.abs(Number(row.remaining)))}
          note={Number(row.remaining) > 0 ? "Por recibir de mensajería" : Number(row.remaining) < 0 ? "Por pagar a mensajería" : "Sin saldo"} />
        {onOpenSettlement && <AppButton className="secondary" type="button" onClick={() => onOpenSettlement(row.id)}
          aria-label={`Abrir liquidación ${settlementNumber(row.number)}`}>Abrir liquidación</AppButton>}
      </li>)}</ul> : <p className="dashboard-empty">No hay liquidaciones pendientes</p>}
    </DashboardPanel>}
    </div>
    <div className="dashboard-tabpanel" role="tabpanel" id="dashboard-tabpanel-2" aria-labelledby="dashboard-tab-2" hidden={tab!=="Inventario"}>
    {onOpenShortageOrder&&<DashboardPanel id="shortages" title="Faltantes por pedidos pendientes" icon="status.error" count={shortages?.length}
      subtitle={shortages?.length?shortageTotals(shortages)+" faltantes":undefined}
      open={!!opens.shortages} toggle={()=>toggle("shortages")}>
      <PendingOrderShortages embedded rows={shortages} failed={shortagesFailed} stock={data?.available_products} companyId={company} onOpen={openShortageOrder}/>
    </DashboardPanel>}
    {data?.available_products && <DashboardPanel id="stock" title="Productos disponibles" subtitle="Inventario y curación/secado"
      icon="module.products" count={data.available_products.length} open={!!opens.stock} toggle={() => toggle("stock")}>
      <SearchField aria-label="Filtrar productos" placeholder="Buscar producto, SKU o variante…" value={stockQuery}
        onChange={event => setStockQuery(event.target.value)} />
      {stock.length ? <ul className="dashboard-records">{stock.map(row => <li className="dashboard-record" key={row.id}>
        <div className="dashboard-record-name"><strong>{row.product}</strong>
          {skus[row.id] && <small>{skus[row.id]}</small>}{row.variant && <small>{row.variant}</small>}
        </div>
        <div className="dashboard-values dashboard-values-three">
          <Metric label="Disponible" value={tally(row.available, "ud")} tone={Number(row.available) > 0 ? "available" : "quiet"} />
          <Metric label="Curación/secado" value={row.curing == null ? "—" : tally(row.curing, "ud")}
            tone={Number(row.curing) > 0 ? "curing" : "quiet"}
            note={[Number(row.estimated) > 0 ? `${number(row.estimated)} estimadas` : "", row.unknown_lots
              ? `${row.unknown_lots} ${row.unknown_lots === 1 ? "lote sin cantidad" : "lotes sin cantidad"}` : ""].filter(Boolean).join(" · ")} />
          <Metric label="Precio general" value={row.general_price == null ? "Sin precio" : cash(row.general_price)} />
        </div>
      </li>)}</ul> : <p className="dashboard-empty">{stockQuery.trim() ? "No hay productos que coincidan con la búsqueda." : "No hay productos disponibles ni en curación/secado."}</p>}
    </DashboardPanel>}
    {hasReorder && <DashboardPanel id="reorder" title="Reorden de materiales" count={low} icon="status.warning"
      open={!!opens.reorder} toggle={() => toggle("reorder")}>
      <SearchField aria-label="Filtrar materiales" placeholder="Buscar material o SKU…" value={materialQuery}
        onChange={event => setMaterialQuery(event.target.value)} />
      {reorder.length ? <ul className="dashboard-records">{reorder.map(row => {
        const available = Number(row.available), minimum = Number(row.minimum);
        const percentage = minimum > 0 && Number.isFinite(available) && Number.isFinite(minimum)
          ? Math.min(100, Math.max(0, available / minimum * 100)) : 0;
        return <li className="dashboard-record" key={row.id}>
          <div className="dashboard-record-name"><strong><AppIcon name="status.warning" /> {row.name}</strong>{row.sku && <small>{row.sku}</small>}</div>
          <div>
            <div className="dashboard-values dashboard-values-three">
              <Metric label="Disponible" value={tally(row.available, row.unit)} />
              <Metric label="Mínimo" value={tally(row.minimum, row.unit)} />
              <Metric label="Faltante" value={tally(Math.max(0, minimum - available), row.unit)} tone="warning" />
            </div>
            <div className="dashboard-progress"><progress value={percentage} max={100} aria-label={`Inventario mínimo de ${row.name}`} />
              <small>{Math.round(percentage)}% del mínimo</small></div>
          </div>
        </li>;
      })}</ul> : <p className="dashboard-empty">{materialQuery.trim() ? "No hay materiales que coincidan con la búsqueda." : "No hay materiales bajo el mínimo."}</p>}
      {!!data?.suggested_production?.length && <IconDetails className="dashboard-suggested">
        <summary>Producción sugerida</summary>
        <div className="table-wrap"><ResponsiveTable showAllMobileFields>
          <thead><tr><th>Producto</th><th>Disponible total</th><th>Mínimo</th><th>Unidades sugeridas</th></tr></thead>
          <tbody>{data.suggested_production.map(row => <tr key={row.id}>
            <td>{row.name}</td><td data-sort-value={row.available}>{number(row.available)}</td>
            <td data-sort-value={row.minimum}>{number(row.minimum)}</td><td data-sort-value={row.suggested}>{number(row.suggested)}</td>
          </tr>)}</tbody>
        </ResponsiveTable></div>
      </IconDetails>}
    </DashboardPanel>}
    </div>
    <div className="dashboard-tabpanel" role="tabpanel" id="dashboard-tabpanel-3" aria-labelledby="dashboard-tab-3" hidden={tab!=="Producción"}>
    {onProduction&&<div className="dashboard-curing-notice" data-pending={ready>0}>
      <Bell size={18} aria-hidden="true"/><span><strong>{ready===1?"1 lote listo":`${ready} lotes listos`}</strong><small>Para confirmar o liberar</small></span>
      <div className="dashboard-curing-actions"><AppButton type="button" onClick={()=>onProduction(undefined,true)}>Ver lotes listos</AppButton>
      <AppButton type="button" className="secondary" onClick={()=>onProduction()}>Ir a Producción</AppButton></div>
    </div>}
    {onProduction && <DashboardPanel id="in-progress" title="Lotes en producción" count={curingError?undefined:inProgress?.length}
      icon="module.production" open={!!opens["in-progress"]} toggle={()=>toggle("in-progress")}>
      {curingError?<p role="alert">No se pudieron consultar los lotes en producción.</p>:
        inProgress==null?<p role="status">Consultando lotes en producción…</p>:
        !inProgress.length?<p className="dashboard-empty">No hay lotes en producción.</p>:
        <ul className="dashboard-records">{[...inProgress].sort((a,b)=>order.compare(a.product_name,b.product_name)||a.batch_number-b.batch_number).map(batch=>
          <li className="dashboard-record" key={batch.id}>
            <div className="dashboard-record-name"><strong>{batch.product_name}</strong><small>{lotCode(batch.batch_number)} · En preparación</small></div>
            <div className="dashboard-curing-actions">
              {batch.planned_quantity!=null&&<Metric label="Unidades previstas" value={tally(batch.planned_quantity,"ud")}/>}
              <AppButton type="button" className="secondary" onClick={()=>onProduction(batch.id)}>Ver documento</AppButton>
            </div>
          </li>)}</ul>}
    </DashboardPanel>}
    {onProduction && <DashboardPanel id="curing" title="Lotes en curación" count={batches?.length} icon="status.pending"
      open={!!opens.curing} toggle={() => toggle("curing")}>
      <SearchField aria-label="Filtrar lotes en curación" placeholder="Buscar producto…" value={curingQuery}
        onChange={event => setCuringQuery(event.target.value)} />
      {curingError ? <p className="error" role="alert">No se pudo consultar la producción en curación.</p>
        : batches == null ? <p role="status">Consultando lotes en curación…</p>
        : !groups.length ? <p className="dashboard-empty">{curingQuery.trim() ? "No hay lotes que coincidan con la búsqueda." : "No hay lotes en curación."}</p>
        : <ul className="dashboard-records">{groups.map(([id, row]) => {
          const group = curing.filter(batch => batch.product_id + ":" + (batch.available_on ?? "") === id);
          const isReady = !!row.availableOn && row.availableOn <= date;
          const confirmation = group.some(batch => batch.opening_stock && !batch.confirmed);
          const release = group.some(batch => !batch.opening_stock || batch.confirmed);
          const expanded = lotGroupOpens[id] ?? DISCLOSURE_INITIALLY_OPEN;
          return <li key={id}>
            <button type="button" className="dashboard-record dashboard-curing-row" data-pending={isReady}
              aria-expanded={expanded} onClick={() => setLotGroupOpens(current => ({ ...current, [id]: !(current[id] ?? DISCLOSURE_INITIALLY_OPEN) }))}>
              <span className="dashboard-record-name"><strong>{row.name}</strong><small>
                <AppIcon name={isReady ? "status.success" : "status.pending"} /> {isReady
                  ? [confirmation && "Listo para confirmar", release && "Listo para liberar"].filter(Boolean).join(" · ")
                  : "En curación"} · {dateLabel(row.availableOn)}</small></span>
              <span className="dashboard-curing-totals"><span><strong>{row.lots}</strong> {row.lots === 1 ? "lote" : "lotes"}</span>
                <span><strong>{row.known ? curingCount.format(row.total) : "—"}</strong> unidades teóricas{row.known && row.missing ? " · parcial" : ""}</span></span>
              <AppIcon name={expanded ? "action.collapse" : "action.expand"} />
            </button>
            {expanded && <ul className="dashboard-lot-links">{group.map(batch => <li key={batch.id}>
              <AppButton type="button" className="secondary" onClick={() => onProduction(batch.id)}>{lotCode(batch.batch_number)} · Ver documento</AppButton>
            </li>)}</ul>}
          </li>;
        })}</ul>}
    </DashboardPanel>}
    </div>
    {onPurchases&&onFunds&&onMaterials&&<div className="dashboard-tabpanel" role="tabpanel" id="dashboard-tabpanel-4"
      aria-labelledby="dashboard-tab-4" hidden={tab!=="Compras y fondos"}>
      {tab==="Compras y fondos"&&<PurchaseFundDashboard company={company} onPurchases={onPurchases} onFunds={onFunds} onMaterials={onMaterials}/>}
    </div>}
  </div>;
}
