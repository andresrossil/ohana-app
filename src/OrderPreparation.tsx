import { saleDocumentLineSeparator } from "./sale-document-model";
import { commercialOrderNumber, commercialOrderSource } from "./sales-document-numbers";
import { preparationComplete } from "./commercial-compact";
import { usePreparationChecklist } from "./preparation-checklist";
import { useEffect, useState } from "react";
import { AppButton } from "./AppIcon";
import { salesTodayRange, salesWorklist } from "./commerce";
import { money, useOperation, type Row } from "./operations";
import { deliveryZoneLabel } from "./delivery-address";
import OrderPreparationDialog, { fulfillmentLabels } from "./OrderPreparationDialog";
import { openInvoiceSelection } from "./SaleDocument";
import ResponsiveTable from "./ResponsiveTable";
import { variantLabel } from "./variant-label";
import "./sales-worklist.css";

const names = new Intl.Collator("es-GT", { sensitivity: "base", numeric: true });
const confirmationDate = new Intl.DateTimeFormat("es-GT", {
  timeZone: "America/Guatemala", dateStyle: "short", timeStyle: "short",
});
function preparationLine(line: Row) {
  const [product, ...size] = String(line.description ?? "").split(saleDocumentLineSeparator);
  return { product, size: variantLabel({ ...line, name: size.join(" · ") }) };
}

export default function OrderPreparation({ company, userId, initialPending=false }: { company: string; userId?: string; initialPending?: boolean }) {
  const state = useOperation(company, "sales");
  const { marks, mark } = usePreparationChecklist(JSON.stringify(["orders", userId, company]));
  const lineKey = (order: Row, line: Row) => JSON.stringify([order.id, line.id, line.variant_id, Number(line.quantity)]);
  const [filters, setFilters] = useState(()=>({...salesTodayRange(),...(initialPending?{from:"0001-01-01"}:{})}));
  const [applied, setApplied] = useState(filters);
  const [orders, setOrders] = useState<Row[]>([]);
  const [view, setView] = useState<"products" | "customers">("products");
  const [pendingOnly, setPendingOnly] = useState(initialPending);
  const [selected, setSelected] = useState<string | null>(null);
  const [printSelection, setPrintSelection] = useState<Set<string>>(new Set());
  const [finishing, setFinishing] = useState<string | null>(null);

  async function load(range = applied) {
    const result: Row[] = await salesWorklist(company, "preparation_list", range);
    setOrders(result);
    setPrintSelection(previous => new Set(result.filter(order => previous.has(order.id)).map(order => order.id)));
    setApplied(range);

  }

  useEffect(() => { void state.run(() => load(filters)); }, [company]);



  const products = new Map<string, { product: string; size: string; quantity: number; lines: string[] }>();
  const customers = new Map<string, { name: string; orders: Row[] }>();
  const pendingOrders = orders.filter((order) => ["invoiced", "preparing"].includes(order.stage));
  const showPendingOnly = view === "products" || pendingOnly;
  const visibleOrders = showPendingOnly ? pendingOrders : orders;
  for (const order of visibleOrders) {
    const customer = customers.get(order.customer_id) ?? { name: order.customer_name, orders: [] as Row[] };
    customer.orders.push(order);
    customers.set(order.customer_id, customer);
    if (view !== "products") continue;
    for (const line of order.lines as Row[]) {
      const item = products.get(line.variant_id) ?? { ...preparationLine(line), quantity: 0, lines: [] };
      item.quantity += Number(line.quantity);
      item.lines.push(lineKey(order, line));
      products.set(line.variant_id, item);
    }
  }
  const sortedProducts = [...products].sort(([, a], [, b]) => names.compare(a.product, b.product) || names.compare(a.size, b.size));
  const sortedCustomers = [...customers].sort(([, a], [, b]) => names.compare(a.name, b.name));
  const visibleCount = visibleOrders.length;
  const printIds = visibleOrders.filter(order => printSelection.has(order.id)).map(order => order.id);
  const toggleInvoice = (id: string, checked: boolean) => setPrintSelection(previous => {
    const next = new Set(previous);
    if (checked) next.add(id);
    else next.delete(id);
    return next;
  });

  return <>
    <section className="intro">
      <div>
        <h1>Preparación de pedidos</h1>
        <p>Reúne los productos y luego separa las unidades de cada pedido.</p>
      </div>
      <AppButton className="secondary" disabled={state.busy} onClick={() => state.run(() => load())}>Actualizar</AppButton>
    </section>
    {state.error && <p className="error" role="alert">{state.error}</p>}
    <section className="catalog preparation-worklist">
      <form className="settings-grid worklist-filters" onSubmit={(event) => {
        event.preventDefault();
        void state.run(() => load(filters));
      }}>
        <label>Confirmados desde<input required type="date" value={filters.from} max={filters.to}
          onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></label>
        <label>Confirmados hasta<input required type="date" value={filters.to} min={filters.from}
          onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></label>
        <div className="form-actions">
          <AppButton iconKey="action.search" disabled={state.busy}>Filtrar</AppButton>
          <AppButton type="button" className="secondary" disabled={state.busy} onClick={() => {
            const next = salesTodayRange();
            setFilters(next);
            void state.run(() => load(next));
          }}>Hoy</AppButton>
        </div>
      </form>
      <div className="toolbar" aria-label="Vistas de preparación">
        <AppButton className="secondary" iconKey="module.products" aria-pressed={view === "products"}
          onClick={() => setView("products")}>Por producto y variante</AppButton>
        <AppButton className="secondary" iconKey="module.customers" aria-pressed={view === "customers"}
          onClick={() => setView("customers")}>Por cliente</AppButton>
        {view === "customers" && <label className="preparation-check">
          <input type="checkbox" checked={pendingOnly} onChange={(event) => setPendingOnly(event.target.checked)} />
          Solo pendientes de preparar
        </label>}
        <AppButton type="button" className="secondary" iconKey="action.print" disabled={state.busy || !printIds.length}
          onClick={() => {
            if (!openInvoiceSelection(company, printIds)) {
              state.setError("Permite las ventanas emergentes para abrir la vista de impresión.");
            }
          }}>Imprimir</AppButton>
        <span>{visibleCount} {visibleCount === 1 ? "pedido" : "pedidos"}</span>
      </div>
      {visibleCount > 0 && <details className="preparation-print-selection">
        <summary>Selección para imprimir · {printIds.length} de {visibleCount}</summary>
        <label className="preparation-check">
          <input type="checkbox" checked={printIds.length === visibleCount}
            ref={node => { if (node) node.indeterminate = printIds.length > 0 && printIds.length < visibleCount; }}
            onChange={event => {
              const checked = event.target.checked;
              setPrintSelection(previous => {
                const next = new Set(previous);
                for (const order of visibleOrders) {
                  if (checked) next.add(order.id);
                  else next.delete(order.id);
                }
                return next;
              });
            }} /> Seleccionar todas las facturas del listado
        </label>
        <ul>
          {visibleOrders.map(order => <li key={order.id}>
            <label className="preparation-check">
              <input type="checkbox" checked={printSelection.has(order.id)}
                onChange={event => toggleInvoice(order.id, event.target.checked)} />
              Pedido #{commercialOrderNumber(order)}{order.invoice_number ? ` · Factura #${order.invoice_number}` : ""} · {order.customer_name}
            </label>
          </li>)}
        </ul>
      </details>}
      {visibleCount === 0 ? <p className="empty" role="status">
        {state.busy ? "Consultando pedidos." : showPendingOnly ? "No hay pedidos pendientes de preparar para esas fechas." : "No hay pedidos confirmados para esas fechas."}
      </p> : view === "products" ? <div className="table-wrap">
        <ResponsiveTable showAllMobileFields>
          <thead><tr><th>Producto</th><th>Variante</th><th>Unidades a reunir</th><th>Preparación</th></tr></thead>
          <tbody>{sortedProducts.map(([id, item]) => <tr key={id}>
            <td>{item.product}</td><td>{item.size}</td><td>{item.quantity}</td>
            <td data-sort-value={item.lines.every((key) => marks.has(key)) ? 1 : 0}>
              <label className="preparation-check">
                <input type="checkbox" aria-label={"Reunido: " + item.product + " · " + item.size}
                  checked={item.lines.every((key) => marks.has(key))}
                  ref={(node) => { if (node) node.indeterminate = item.lines.some((key) => marks.has(key)) && !node.checked; }}
                  onChange={(event) => mark(item.lines, event.target.checked)} />
                {item.lines.every((key) => marks.has(key)) ? "Reunido" : "Marcar reunido"}
              </label>
            </td>
          </tr>)}</tbody>
        </ResponsiveTable>
      </div> : sortedCustomers.map(([id, customer]) => (
        <div key={id} className="preparation-orders">
          {customer.orders.map(order => (
            <details key={order.id} open className="preparation-order-card">
              <summary className="preparation-order-heading">
                <strong>{customer.name}</strong>
                <span>Pedido #{commercialOrderNumber(order)} · {commercialOrderSource(order)}</span>
                <strong>{money(order.total, order.currency)}</strong>
              </summary>
              <div className="preparation-order-body">
                <div className="preparation-order-meta">
                  <span>{fulfillmentLabels[order.stage]}</span>
                  <time dateTime={order.confirmed_at}>{confirmationDate.format(new Date(order.confirmed_at))}</time>
                </div>
                <details className="preparation-order-delivery">
                  <summary>Información de entrega</summary>
                  <p><strong>Teléfono</strong> {order.phone || "-"}</p>
                  <p><strong>Dirección</strong> {[order.address, order.department, deliveryZoneLabel(order.zone)].filter(Boolean).join(" · ") || "-"}</p>
                </details>
                <ul className="preparation-order-lines">
                  {(order.lines as Row[]).map(line => {
                    const item = preparationLine(line);
                    const key = lineKey(order, line);
                    const complete = preparationComplete(order.stage);
                    return <li key={line.id}>
                      <label className="preparation-order-line">
                        <span><strong>{item.product}</strong>
                          {item.size && <small>{item.size}</small>}
                          {line.is_gift && <small>Regalo</small>}
                        </span>
                        <strong className="preparation-order-quantity">×{line.quantity}</strong>
                        <input type="checkbox" aria-label={["Reunido:", item.product, item.size].filter(Boolean).join(" ")}
                          checked={complete || marks.has(key)} disabled={complete}
                          onChange={event => mark([key], event.target.checked)} />
                      </label>
                    </li>;
                  })}
                </ul>
                <footer className="preparation-order-actions">
                  <AppButton className="secondary" iconKey="action.expand" onClick={() => setSelected(order.id)}>Ver pedido</AppButton>
                  {state.canWrite && ["invoiced", "preparing"].includes(order.stage) &&
                    <AppButton iconKey="action.confirm" disabled={state.busy} onClick={() => setFinishing(order.id)}>
                      Confirmar preparación
                    </AppButton>}
                </footer>
              </div>
            </details>
          ))}
        </div>
      ))}
    </section>
    {selected && <OrderPreparationDialog company={company} orderId={selected} onClose={() => setSelected(null)} onSaved={() => load()} />}
    {finishing && <OrderPreparationDialog finishOnly company={company} orderId={finishing}
      onClose={() => setFinishing(null)} onSaved={async () => { await load(); setFinishing(null); }} />}
  </>;
}
