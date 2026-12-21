import { commercialOrderNumber, commercialOrderSource, salesDocumentNumber } from "./sales-document-numbers";
import type { SalesMonthRange } from "./dashboard-sales-model";
import { adminDate, adminMoney as money } from "./admin-presentation";
import { OrderShortageMetrics } from "./OrderShortageMetrics";
import "./order-shortages.css";
import { useEffect, useState } from "react";
import { ChevronDown, Share2 } from "lucide-react";
import ProductionMenu from "./ProductionMenu";
import { roundMoney } from "./sale-form-model";
import { AppButton, AppIcon } from "./AppIcon";
import { confirmAction } from "./ConfirmDialog";
import { request, salesTodayRange, salesWorklist } from "./commerce";
import { keyedRequest, useOperation, type Row } from "./operations";
import AdminBatchPayments from "./AdminBatchPayments";
import OrderDeliveryDialog from "./OrderDeliveryDialog";
import OrderPreparationDialog, { fulfillmentLabels } from "./OrderPreparationDialog";
import ResponsiveTable from "./ResponsiveTable";
import SaleEditor from "./SaleEditor";
import SearchSelect from "./SearchSelect";
import { openInvoiceSelection, openSaleDocument, supportsSharedOrderPDF } from "./SaleDocument";
import { paymentMethods } from "./payment-methods";
import "./couriers.css";
import "./sales-worklist.css";

const statusLabels: Record<string, string> = {
  ...fulfillmentLabels, settled: "Ruta liquidada", cancelled: "Cancelado", expired: "Vencido",
};
const pageSize = 50;
const beginning = "0001-01-01";
const orderDate = new Intl.DateTimeFormat("es-GT", {
  timeZone: "America/Guatemala", timeStyle: "short",
});

function searchKey(value: unknown) {
  return String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es").replace(/#/g, "");
}

export default function Sales({ company, currency = "GTQ", initialFilter = "", initialMonth, initialOrder, canCreateCustomer = false }: { company: string; currency?: string; initialFilter?: string; initialMonth?: SalesMonthRange; initialOrder?: string; canCreateCustomer?: boolean }) {
  const state = useOperation(company, "sales");
  const [filters, setFilters] = useState(() => ({ ...(initialMonth ?? (initialFilter ? { ...salesTodayRange(), from: "0001-01-01" } : salesTodayRange())), customer: "", status: initialFilter }));
  const [applied, setApplied] = useState(filters);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [customers, setCustomers] = useState<Row[]>([]);
  const [orders, setOrders] = useState<Row[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [cancelOrder, setCancelOrder] = useState<Row | null>(null);
  const [editor, setEditor] = useState<Row | null | undefined>();
  const [viewOrder, setViewOrder] = useState<{ id: string; finishOnly?: boolean } | null>(()=>initialOrder?{id:initialOrder}:null);
  const [labelDate, setLabelDate] = useState("");
  const [selectedPayments,setSelectedPayments]=useState<Record<string,Row>>({});
  const [batchPayments,setBatchPayments]=useState(false);
  const [managedOrder, setManagedOrder] = useState<string | null>(null);

  async function load(next = applied, nextPage = page, query = appliedSearch) {
    const key = searchKey(query).trim();
    const start = nextPage * pageSize;
    let result = await salesWorklist(company, "invoice_headers", { ...next, offset: key ? 0 : start });
    if (key) {
      const matches: Row[] = [];
      for (let offset = 0; ; offset += pageSize) {
        matches.push(...result.orders.filter((order: Row) =>
          [order.customer_snapshot?.name, order.number, order.commercial_order_number, order.invoice_number].some(value => searchKey(value).includes(key))));
        if (!result.has_more || matches.length > start + pageSize) break;
        result = await salesWorklist(company, "invoice_headers", { ...next, offset: offset + pageSize });
      }
      result = { orders: matches.slice(start, start + pageSize), has_more: matches.length > start + pageSize };
    }
    if (nextPage > 0 && result.orders.length === 0) {
      await load(next, nextPage - 1, query);
      return;
    }
    setOrders(result.orders);
    setHasMore(result.has_more);
    setApplied(next);
    setAppliedSearch(query);
    setPage(nextPage);
  }

  useEffect(() => {
    void state.run(async () => {
      const [clients] = await Promise.all([salesWorklist(company, "invoice_customers"), load(filters, 0)]);
      setCustomers(clients);
    });
  }, [company]);

  const [shippingOrder, setShippingOrder] = useState<Row | null>(null);
  const reload = () => load();
  function printOrder(orderId: string, format: "invoice" | "order" | "label") {
    const opened = format === "invoice" ? openInvoiceSelection(company, [orderId])
      : openSaleDocument(() => salesWorklist(company, "detail", { order: orderId }), format, company);
    if (!opened) {
      state.setError("Permite las ventanas emergentes para abrir la vista de impresi�n.");
    }
  }

  function printDayLabels(date: string) {
    if (!openSaleDocument(async () => {
      const candidates: Row[] = [];
      for (let offset = 0; ; offset += pageSize) {
        const result = await salesWorklist(company, "invoice_headers", { from: date, to: date, offset });
        candidates.push(...result.orders.filter((order: Row) =>
          order.courier_name && !order.settled &&
          ["invoiced", "preparing", "finished", "courier"].includes(order.display_status)));
        if (!result.has_more) break;
      }
      const labels: Row[] = [];
      for (let offset = 0; offset < candidates.length; offset += 8) {
        const details = await Promise.all(candidates.slice(offset, offset + 8).map((order) =>
          salesWorklist(company, "detail", { order: order.id })));
        labels.push(...details.filter(({ delivery, order, settled }) =>
          delivery?.kind === "courier" && ["pending", "in_transit"].includes(delivery.status) &&
          ["pending", "dispatched"].includes(order.status) && order.fulfillment_stage !== "draft" && !settled));
      }
      return labels.reverse();
    }, "labels")) {
      state.setError("Permite las ventanas emergentes para imprimir las etiquetas.");
      return;
    }
    setLabelDate("");
  }

  const dateSummary = applied.from === beginning
    ? `Hasta ${adminDate(applied.to)}`
    : applied.from === applied.to
      ? adminDate(applied.to)
      : `${adminDate(applied.from)} - ${adminDate(applied.to)}`;
  const activeStatus = ["", "draft", "invoices", "closed"].includes(applied.status)
    ? ""
    : applied.status === "to_prepare" ? "Por preparar"
    : applied.status === "to_pay" ? "Por cobrar"
    : statusLabels[applied.status];
  const filterSummary = [
    dateSummary,
    customers.find(client => client.id === applied.customer)?.name,
    activeStatus,
  ].filter(Boolean).join(" � ");

  return <div className="sales-worklist">
    <div className="sales-worklist-sticky">
      <section className="sales-worklist-header">
        <h1>Ventas y pedidos</h1>
        {state.canWrite && <AppButton iconKey="action.add" aria-label="Nuevo pedido" onClick={() => setEditor(null)}>Nuevo<span className="sales-new-order-suffix"> pedido</span></AppButton>}
        <AppButton className="secondary catalog-icon-button" iconKey="action.print" aria-label="Imprimir etiquetas del d�a"
          title="Imprimir etiquetas del d�a" onClick={() => setLabelDate(salesTodayRange().from)} />
      </section>
      <div className="sales-worklist-tabs" role="group" aria-label="Tipo de documento">
        {[["","Todos"],["draft","Pedidos"],["invoices","Facturas"],["closed","Cancelados"]].map(([status,label])=>
          <button type="button" key={label} className="secondary" aria-pressed={applied.status===status} disabled={state.busy} onClick={()=>{
            const next={...filters,status};setFilters(next);void state.run(()=>load(next,0));
          }}>{label}</button>)}
      </div>
    </div>
    {labelDate && <div className="overlay"><section className="modal operations-dialog" role="dialog" aria-modal="true" aria-labelledby="bulk-label-title"
      onKeyDown={(event) => { if (event.key === "Escape") setLabelDate(""); }}>
      <h2 id="bulk-label-title">Imprimir etiquetas del d�a</h2>
      <form onSubmit={(event) => { event.preventDefault(); printDayLabels(labelDate); }}>
        <label>Fecha del pedido<input type="date" required autoFocus value={labelDate}
          onChange={(event) => { if (event.target.value) setLabelDate(event.target.value); }} /></label>
        <div className="form-actions">
          <AppButton type="submit" iconKey="action.print">Abrir vista de impresi�n</AppButton>
          <AppButton type="button" className="secondary" onClick={() => setLabelDate("")}>Cancelar</AppButton>
        </div>
      </form>
    </section></div>}
    {state.error && !cancelOrder && !shippingOrder && <p className="error" role="alert" style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{state.error}</p>}
    <section className="catalog sales-worklist-list">
      <form role="search" className="sales-worklist-search" onSubmit={event => {
        event.preventDefault();
        void state.run(() => load(applied, 0, search.trim()));
      }}>
        <input type="search" aria-label="Buscar por cliente, pedido o factura" placeholder="Cliente, pedido o factura"
          value={search} onChange={event => setSearch(event.target.value)} />
        <AppButton type="submit" className="secondary catalog-icon-button" iconKey="action.search" disabled={state.busy} aria-label="Buscar" title="Buscar" />
        <AppButton type="button" className="secondary catalog-icon-button" iconKey="action.refresh" aria-label="Actualizar"
          title="Actualizar" disabled={state.busy} onClick={() => state.run(reload)} />
        {appliedSearch && <AppButton type="button" className="secondary catalog-icon-button" iconKey="action.cancel" disabled={state.busy}
          aria-label="Limpiar b�squeda" title="Limpiar b�squeda" onClick={() => {
            setSearch("");
            void state.run(() => load(applied, 0, ""));
          }} />}
      </form>
      <details className="sales-worklist-filters">
        <summary>
          <AppIcon name="control.filter" />
          <strong>Filtros</strong>
          <small>{filterSummary}</small>
          <ChevronDown className="sales-filters-chevron" size={16} aria-hidden="true" />
        </summary>
      <form className="settings-grid worklist-filters" onSubmit={(event) => {
        event.preventDefault();
        void state.run(() => load(filters, 0));
      }}>
        <label>Fecha desde<input type="date" value={filters.from === beginning ? "" : filters.from} max={filters.to}
          onChange={(e) => setFilters({ ...filters, from: e.target.value || beginning })} />
          {filters.from === beginning && <small>Desde el inicio</small>}</label>
        <label>Fecha hasta<input required type="date" value={filters.to} min={filters.from}
          onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></label>
        <label>Cliente<SearchSelect value={filters.customer} onChange={(e) => setFilters({ ...filters, customer: e.target.value })}>
          <option value="">Todos los clientes</option>
          {customers.map((client) => <option key={client.id} value={client.id}>{client.name}{client.code ? ` � ${client.code}` : ""}</option>)}
        </SearchSelect></label>
        <label>Estado<SearchSelect value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
          <option value="">Todos los estados</option>
          {[["invoices","Facturas"],["closed","Cancelados"],["to_prepare","Por preparar"],["to_pay","Por cobrar"],...Object.entries(statusLabels)].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SearchSelect></label>
        <div className="form-actions">
          <AppButton iconKey="action.search" disabled={state.busy}>Filtrar</AppButton>
          <AppButton type="button" className="secondary" disabled={state.busy} onClick={() => {
            const next = { ...salesTodayRange(), customer: "", status: "" };
            setFilters(next);
            void state.run(() => load(next, 0));
          }}>Hoy</AppButton>
        </div>
      </form>
      </details>
      {!!Object.keys(selectedPayments).length&&<div className="actions">
        <AppButton disabled={!state.canWrite||state.busy} onClick={()=>setBatchPayments(true)}>Registrar pagos ({Object.keys(selectedPayments).length})</AppButton>
        <AppButton className="secondary" onClick={()=>setSelectedPayments({})}>Limpiar selecci�n</AppButton>
      </div>}
      <div className="table-wrap" aria-busy={state.busy}>
        <ResponsiveTable className="sales-worklist-table" mobileTable={false} mobileBreakpoint={900} showAllMobileFields compactRowActions>
          <thead><tr><th aria-label="Seleccionar"></th><th>Cliente</th><th>Documento</th><th>Fecha</th><th>Total</th><th>Pagado</th><th>Pendiente</th><th>Entrega</th><th>Forma de pago</th><th>Estado</th><th>Acciones</th><th aria-label="M�s acciones"></th></tr></thead>
          <tbody>{orders.map((order) => {
            const draft = order.fulfillment_stage === "draft";
            const shippingPending = order.web_shipping_pending === true;
            const closed = ["cancelled", "expired"].includes(order.status);
            const editable = state.canWrite && order.status === "pending" && !order.settled &&
              ["draft", "invoiced"].includes(order.fulfillment_stage);
            const active = state.canWrite && ["pending", "dispatched"].includes(order.status) && !order.settled;
            const balance = draft || closed || order.balance == null ? null : Number(order.balance);
            // The existing customer balance is total minus covered payments, floored at zero.
            const paid = balance == null ? null : roundMoney(Number(order.total) - balance);
            const pay = state.canWrite && balance != null && balance > 0;
            const manage = () => setManagedOrder(order.id);
            const view = (finishOnly = false) => setViewOrder({ id: order.id, finishOnly });
            const confirmDraft = () => state.run(async () => {
                const current = await salesWorklist(company, "detail", { order: order.id });
                if (current.order.web_shipping_pending) throw Error("Confirma el envío antes de facturar.");
                if (current.master_data_warning) {
                  await confirmAction(`${current.master_data_warning} El pedido no se confirm�. �brelo para elegir una direcci�n vigente y vuelve a intentarlo.`, {
                    title: "Revisa la direcci�n del pedido",
                    confirmText: "Entendido",
                    cancelText: null,
                  });
                  return;
                }
                if (!await confirmAction("�El cliente confirm� el pedido? Se comprobar�n las existencias y, si alcanzan, se reservar�n las unidades del pedido.",
                  { title: "Convertir en factura", confirmText: "Convertir en factura" })) return;
                try {
                  await keyedRequest(company, "sales_fulfillment", { order: order.id, expected_stage: "draft", expected_revision: current.order.revision }, "confirm_customer");
                } catch (error) {
                  const {message,details}=error as {message?:string;details?:string};
                  const stockWarning="El pedido sigue en borrador. Revisa estas existencias:";
                  if(!message?.startsWith(stockWarning))throw error;
                  let shortages:Row[]=[];
                  try { const parsed=JSON.parse(details??"[]");if(Array.isArray(parsed))shortages=parsed; } catch { /* Legacy database error without structured detail. */ }
                  await confirmAction("No se puede confirmar el pedido por falta de existencias",{
                    title:"Inventario insuficiente",confirmText:"Entendido",cancelText:null,variant:"stock-shortage",
                    content:<div className="shortage-warning-content">
                      {shortages.length?shortages.map((row,index)=><article className="shortage-card" key={index}>
                        <strong>{row.product}</strong><small>{[row.sku,row.variant].filter(Boolean).join(" � ")}</small>
                        <OrderShortageMetrics row={row} requestLabel="Solicitado"/>
                      </article>):<p className="shortage-legacy">{message.slice(stockWarning.length).trim()}</p>}
                      <p>El pedido permanecer� pendiente de confirmaci�n. No se realizaron movimientos ni reservas de inventario.</p>
                    </div>,
                  });
                  return;
                }
                await reload();
              });
            let primary: { label: string; run: () => void } | undefined;
            if (active && order.status === "pending" && draft) primary = shippingPending
              ? { label: "Confirmar envío", run: () => setShippingOrder(order) }
              : { label: "Convertir en factura", run: confirmDraft };
            else if (active && order.status === "pending" && ["invoiced", "preparing"].includes(order.fulfillment_stage)) {
              primary = { label: "Confirmar preparaci�n", run: () => view(true) };
            }
            else if (pay) primary = { label: "Registrar pago", run: manage };
            const document = "#" + (salesDocumentNumber(order));
            return <tr key={order.id} data-draft={draft || undefined} data-selectable={pay || undefined}>
              <td className="sales-row-select" data-sort-value={selectedPayments[order.id]?1:0}>{pay&&<input type="checkbox"
                aria-label={`Seleccionar factura ${document} para cobro`} checked={!!selectedPayments[order.id]}
                disabled={!selectedPayments[order.id]&&Object.keys(selectedPayments).length>=50}
                onChange={event=>{const checked=event.target.checked;setSelectedPayments(previous=>{
                  const next={...previous};if(checked)next[order.id]=order;else delete next[order.id];return next;
                });}}/>}</td>
              <td className="sales-row-client"><strong>{order.customer_snapshot.name}</strong></td>
              <td className="sales-row-number" data-sort-value={commercialOrderNumber(order)}><strong>Pedido #{commercialOrderNumber(order)}</strong>{!draft && order.invoice_number && <div>Factura #{order.invoice_number}</div>}<small>{commercialOrderSource(order)}</small></td>
              <td className="sales-row-date" data-sort-value={order.created_at}>{adminDate(order.created_at)} � {orderDate.format(new Date(order.created_at))}</td>
              <td className="sales-row-total" data-sort-value={shippingPending ? "" : order.total}><strong>{shippingPending ? "Por confirmar" : money(order.total, order.currency)}</strong></td>
              <td className="sales-row-paid" data-sort-value={paid ?? ""}><strong className={paid == null ? "sales-amount-na" : "sales-amount-ok"}>{paid == null ? "-" : money(paid, order.currency)}</strong></td>
              <td className="sales-row-balance" data-sort-value={balance ?? ""}><strong className={balance == null ? "sales-amount-na" : balance > 0 ? "sales-amount-due" : "sales-amount-ok"}>{balance == null ? "-" : money(balance, order.currency)}</strong></td>
              <td className="sales-row-delivery">{shippingPending ? <strong>Envío por confirmar</strong> : order.courier_name || (order.delivery === "delivery" ? "Domicilio" : "Retiro")}</td>
              <td className="sales-row-method">{paymentMethods.find(method => method.value === order.payment)?.label || "-"}</td>
              <td className="sales-row-status"><strong>{draft?"Pedido":"Factura"}</strong><span className="sales-status" data-status={order.display_status}><AppIcon name={closed ? "status.archived" : draft ? "status.warning" : "status.active"} />{closed?(statusLabels[order.display_status] ?? order.display_status):draft?"Por confirmar":order.status==="dispatched"?"Preparada":"Por preparar"}</span>
                {balance!=null&&<small>{balance===0?"Pagada":paid&&paid>0?"Pago parcial":"Pago pendiente"}</small>}
                {order.settlement_state&&<small>{order.settlement_state==="settled"?"Ruta liquidada":order.settlement_state==="draft"?"Ruta en borrador":"Ruta por liquidar"}</small>}</td>
              <td className="sales-row-action"><div className="sales-row-buttons">
                <AppButton className="secondary" onClick={() => view()}>{draft?"Ver pedido":"Ver factura"}</AppButton>
                {primary && <AppButton disabled={state.busy} onClick={primary.run}>{primary.label}</AppButton>}
              </div></td>
              <td className="sales-row-menu"><ProductionMenu document={document}>
                  {editable && <AppButton className="secondary" iconKey="action.edit" onClick={() => setEditor(order)}>{draft?"Editar pedido":"Editar factura"}</AppButton>}
                  {supportsSharedOrderPDF(company, order) && <AppButton className="secondary" onClick={() => printOrder(order.id, "order")}>Descargar pedido (PDF)</AppButton>}
                  {(!draft || !supportsSharedOrderPDF(company, order)) && <AppButton className="secondary" iconKey={draft ? undefined : "action.print"} onClick={() => printOrder(order.id, "invoice")}>{draft?<><Share2 size={16} aria-hidden="true"/>Compartir pedido</>:"Imprimir factura"}</AppButton>}
                  <AppButton className="secondary" iconKey="action.print" onClick={() => printOrder(order.id, "label")}>Imprimir etiqueta</AppButton>
                  {pay && primary?.label !== "Registrar pago" && <AppButton className="secondary" iconKey="action.confirm" onClick={manage}>Registrar pago</AppButton>}
                  {!draft && <AppButton className="secondary" iconKey="action.confirm" onClick={manage}>Consultar pagos</AppButton>}
                  {active && <AppButton className="danger" iconKey="action.cancel" onClick={() => setCancelOrder(order)}>Cancelar pedido</AppButton>}
              </ProductionMenu></td>
            </tr>;
          })}</tbody>
        </ResponsiveTable>
        {!orders.length && <p className="empty">{state.busy ? "Consultando facturas." : "No hay pedidos ni facturas para los filtros seleccionados."}</p>}
      </div>
      {(page > 0 || hasMore) && <div className="toolbar">
        <AppButton className="secondary" disabled={state.busy || page === 0} onClick={() => state.run(() => load(applied, page - 1))}>Anterior</AppButton>
        <span>P�gina {page + 1}</span>
        <AppButton className="secondary" disabled={state.busy || !hasMore} onClick={() => state.run(() => load(applied, page + 1))}>Siguiente</AppButton>
      </div>}
    </section>
    {shippingOrder && <div className="overlay">
      <section className="modal operations-dialog" role="dialog" aria-modal="true" aria-label="Confirmar envío">
        <h2>Confirmar envío</h2>
        <p>Pedido #{commercialOrderNumber(shippingOrder)} · {shippingOrder.customer_snapshot.name}</p>
        {state.error && <p className="error" role="alert">{state.error}</p>}
        <form onSubmit={event => {
          event.preventDefault();
          const amount = Number(new FormData(event.currentTarget).get("shipping"));
          void state.run(async () => {
            await request("erp_resolve_web_shipping", {
              p_company: company, p_order: shippingOrder.id,
              p_expected_revision: shippingOrder.revision, p_amount: amount,
            });
            setShippingOrder(null);
            await reload();
          });
        }}>
          <label>Costo definitivo ({shippingOrder.currency})<input name="shipping" type="number" inputMode="decimal"
            min="0" max="99999999.99" step="0.01" required disabled={state.busy} /></label>
          <div className="form-actions">
            <AppButton type="button" className="secondary" disabled={state.busy} onClick={() => setShippingOrder(null)}>Cerrar</AppButton>
            <AppButton type="submit" disabled={state.busy}>Guardar costo</AppButton>
          </div>
        </form>
      </section>
    </div>}
    {editor !== undefined && <SaleEditor company={company} canCreateCustomer={canCreateCustomer} orderId={editor?.id} currency={editor?.currency || currency} onClose={() => setEditor(undefined)} onSaved={reload} />}
    {viewOrder && <OrderPreparationDialog company={company} orderId={viewOrder.id} finishOnly={viewOrder.finishOnly} onClose={() => setViewOrder(null)} onSaved={reload} />}
    {batchPayments&&<AdminBatchPayments company={company} orders={Object.values(selectedPayments)}
      onClose={()=>setBatchPayments(false)} onSaved={async()=>{await reload();setSelectedPayments({});}}/>}
    {managedOrder && <OrderDeliveryDialog company={company} orderId={managedOrder} onClose={() => setManagedOrder(null)} onSaved={reload} />}
    {cancelOrder && <div className="overlay">
      <section className="modal operations-dialog" role="dialog" aria-modal="true" aria-label="Cancelar pedido">
        <h2>Cancelar pedido</h2>
        {state.error && <p className="error" role="alert" style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{state.error}</p>}
        <p>Pedido #{commercialOrderNumber(cancelOrder)} � {cancelOrder.customer_snapshot.name} � {money(cancelOrder.total, cancelOrder.currency)}</p>
        <form onSubmit={(event) => {
          event.preventDefault();
          const reason = new FormData(event.currentTarget).get("reason");
          void state.run(async () => {
            await keyedRequest(company, "sales", { order: cancelOrder.id, reason }, "cancel");
            setCancelOrder(null);
            await reload();
          });
        }}>
          <p>El saldo del documento quedar� en cero. Si el inventario ya sali�, se devolver�. Si hay reservas, se liberar�n. Revierte los pagos y saldos aplicados antes de cancelar.</p>
          <label>Motivo de cancelaci�n<input name="reason" required minLength={5} maxLength={500} /></label>
          <label><input type="checkbox" required /> Confirmo esta operaci�n</label>
          <div className="form-actions">
            <AppButton disabled={state.busy}>Confirmar</AppButton>
            <AppButton type="button" className="secondary" disabled={state.busy} onClick={() => setCancelOrder(null)}>Volver</AppButton>
          </div>
        </form>
      </section>
    </div>}
  </div>;
}
