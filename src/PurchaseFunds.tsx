import { AdminFilters } from "./AdminLayout";
import { adminDate, adminMoney as money } from "./admin-presentation";
import { useCompactFormViewport } from "./compact-form-viewport";
import { receiptFundWarning } from "./purchase-receipt-preview";
import { fundAmountTone } from "./purchase-fund-model";
import "./purchase-capture.css";
import "./purchase-receipt-dialog.css";
import PurchaseAmounts from "./PurchaseAmounts";
import PurchaseCapturedLines from "./PurchaseCapturedLines";
import { purchaseLineTotal, purchasePricePolicy, savedPurchasePricePolicy } from "./purchase-line-model";
import PurchasePriceHistory from "./PurchasePriceHistory";
import PurchaseSupplierPicker from "./PurchaseSupplierPicker";
import "./commercial-compact.css";
import "./sales-worklist.css";
import { supplierQuoteMessage } from "./supply-planning";
import "./supply-planning.css";
import { useEffect, useId, useRef, useState } from "react";
import { Share2 } from "lucide-react";
import { AppButton, AppIcon } from "./AppIcon";
import { request } from "./commerce";
import { keyedRequest, operation, today, useOperation, type Row } from "./operations";
import SearchSelect from "./SearchSelect";
import ResponsiveTable from "./ResponsiveTable";
import { confirmAction } from "./ConfirmDialog";
import { supabase } from "./client";

const readPurchase = (company: string, action: string, data: Row = {}) =>
  request("manage_purchase", { p_company: company, p_action: action, p_data: data });
const changePurchase = (company: string, action: string, data: Row) =>
  keyedRequest(company, "manage_purchase", data, action);
const line = () => ({ material: "", presentation: "", unit: "", quantity: "1", unit_price: "0", discount: "0", price_policy: "update", notes: "" });
const expense = () => ({ concept: "", amount: "", fund: "", notes: "", acquisition: false });
const labels: Record<string,string> = { draft: "Borrador", received: "Recibida", cancelled: "Cancelada" };

export function PurchaseFundImpact({ rows, estimated = false }: { rows: Row[]; estimated?: boolean }) {
  return <ResponsiveTable showAllMobileFields>
    <thead><tr><th>Fondo</th><th>Saldo actual</th><th>Importe</th><th>Proyectado</th><th>Faltante</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.id}>
      <td>{row.fund_name}</td>
      {["balance", "amount", "projected", "deficit"].map(field => <td key={field} data-sort-value={row[field]}
        data-fund-tone={field === "deficit" ? fundAmountTone(-Number(row[field]), !estimated) : field === "amount" ? "neutral" : fundAmountTone(Number(row[field]))}>
        {money(row[field], row.currency)}
      </td>)}
    </tr>)}</tbody>
  </ResponsiveTable>;
}

function ReceiptFundCards({ rows }: { rows: Row[] }) {
  return <div className="purchase-fund-cards">{rows.map(row => <article key={row.id}>
    <h4>{row.fund_name}</h4>
    <dl>
      {([
        ["balance", "Saldo actual"], ["amount", "Importe de compra"],
        ["projected", "Saldo proyectado"], ["deficit", "Faltante"],
      ] as const).map(([field, label]) => <div key={field}>
        <dt>{label}</dt><dd data-fund-tone={field === "deficit" ? fundAmountTone(-Number(row[field]))
          : field === "amount" ? "neutral" : fundAmountTone(Number(row[field]))}>{money(row[field], row.currency)}</dd>
      </div>)}
    </dl>
  </article>)}</div>;
}
const receiptDeficit = (rows: Row[]) => rows.reduce((total, row) => total + Math.round(Number(row.deficit) * 100), 0) / 100;

export default function PurchaseFunds({ company, currency, catalog, onChanged, canManage, create, onClose, catalogVersion, initialId,onInitialOpen, historical = [], onViewHistorical }: {
  historical?: Row[]; onViewHistorical?: (row: Row) => void;
  company: string; currency: string; catalog: Row; canManage: boolean; create?: boolean; catalogVersion?: number;
  onChanged: () => Promise<void>; onClose?: () => void; initialId?:string; onInitialOpen?:()=>void;
}) {
  const state = useOperation(company, "inventory");
  const [documents, setDocuments] = useState<Row[]>([]);
  const [planLines, setPlanLines] = useState<Row[]>([]);
  const [supplierContacts, setSupplierContacts] = useState<Row[]>([]);
  const [supplierMessages, setSupplierMessages] = useState<Row[]>([]);
  const [messageIndex, setMessageIndex] = useState(0);
  const [messageNotice, setMessageNotice] = useState("");
  const [funds, setFunds] = useState<Row[]>([]);
  const [presentations,setPresentations]=useState<Row[]>([]);
  const [prices,setPrices]=useState<Row[]>([]);
  const [types, setTypes] = useState<Row[]>([]);
  const [selected, setSelected] = useState<Row | null>(null);
  const [draft, setDraft] = useState<Row | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("draft");
  const [projection, setProjection] = useState<Row | null>(null);
  const [warning, setWarning] = useState<Row | null>(null);
  const [supplierFilter, setSupplierFilter] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [capitalizing, setCapitalizing] = useState(false);
  const [capital, setCapital] = useState<Record<string,string>>({});
  const formId = useId();
  const warningTitleId = useId();
  const lock = useRef(false);
  const receiptBody = useRef<HTMLDivElement>(null);
  const warningDialog = useRef<HTMLDialogElement>(null);
  const supplierMessageDialog = useRef<HTMLDialogElement>(null);
  const receiveButton = useRef<HTMLButtonElement>(null);
  useCompactFormViewport(receiptBody, ".purchase-receipt-dialog");

  const warningOpen = warning !== null;
  useEffect(() => {
    const dialog = supplierMessageDialog.current;
    if (supplierMessages.length && dialog && !dialog.open) dialog.showModal();
    else if (!supplierMessages.length && dialog?.open) dialog.close();
  }, [supplierMessages.length]);
  useEffect(() => {
    if (!warningOpen) return;
    const dialog = warningDialog.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      requestAnimationFrame(() => receiveButton.current?.focus({ preventScroll: true }));
    };
  }, [warningOpen]);
  const [original, setOriginal] = useState("");
  const [activeLine, setActiveLine] = useState<number | null>(null);
  const [lineEditSnapshot, setLineEditSnapshot] = useState<Row | null>(null);
  const [extraSuppliers, setExtraSuppliers] = useState<Row[]>([]);
  const suppliers = [...new Map<string, Row>([...catalog.suppliers, ...extraSuppliers].map(row => [row.id, row])).values()];
  const dirty = !!draft && JSON.stringify(draft) !== original;
  const start = (data: Row, active: number | null) => {
    setDraft(data);
    setOriginal(JSON.stringify(data));
    setActiveLine(active);
    setLineEditSnapshot(active === null ? null : data);
    setExpensesOpen(false);
    state.setError("");
  };
  const focusLine = (index: number) => {
    setActiveLine(index);
    requestAnimationFrame(() => document.getElementById("purchase-material-" + index)?.focus());
  };
  const blank = () => ({ supplier: "", reference: "", date: today(), currency, exchange_rate: "1", notes: "", lines: [line()], expenses: [] });
  async function load() {
    const [rows, configuration, materialTypes, planned, contacts] = await Promise.all([
      readPurchase(company, "list"), readPurchase(company, "configuration"),
      supabase.from("material_types").select("*").eq("company_id", company).order("name"), operation(company, "purchase_plan"),
      supabase.from("business_partners").select("id,phone,whatsapp").eq("company_id", company).eq("partner_type", "supplier"),
    ]);
    if (materialTypes.error) throw materialTypes.error;
    setDocuments(rows); setFunds(configuration); setTypes(materialTypes.data); setPlanLines(planned??[]); setSupplierContacts(contacts.data??[]);
  }
  useEffect(() => { void state.run(load); }, [company, catalogVersion]);
  useEffect(() => {
    let active=true;
    void Promise.all([
      supabase.from("presentations").select("id,name,raw_material_id,supplier_id,unit_id,quantity,created_at").eq("company_id",company).eq("active",true).order("created_at"),
      supabase.from("price_history").select("presentation_id,amount,currency,effective_on,voided_at").eq("company_id",company).is("voided_at",null)
        .or(`effective_on.is.null,effective_on.lte.${today()}`).order("effective_on",{ascending:false,nullsFirst:false}).order("created_at",{ascending:false}),
    ]).then(([offers,history])=>{if(active){setPresentations(offers.data??[]);setPrices(history.data??[]);}});
    return()=>{active=false;};
  },[company]);
  useEffect(() => { if (create) start(blank(), 0); }, [create]);
  useEffect(() => {
    setProjection(null);
    if (!draft || !draft.lines.every((item: Row) => item.material && Number(item.quantity) > 0)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void readPurchase(company, "preview", draft).then(value => { if (active) setProjection(value); }).catch(() => {});
    }, 200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [company, draft, funds, types]);
  const open = (row: Row) => { setSelected(row); start(row.draft, null); setWarning(null); setReason(""); setCapitalizing(false); };
  useEffect(() => {
    const match = initialId && documents.find(row => row.id === initialId);
    if (match) { open(match); onInitialOpen?.(); }
  }, [initialId,documents]);
  const close = () => { setSupplierMessages([]); setDraft(null); setSelected(null); setWarning(null); setCapitalizing(false); onClose?.(); };
  const openSupplierMessages = () => {
    if (!draft) return;
    const grouped = new Map<string, Row[]>();
    draft.lines.filter((item: Row) => item.material).forEach((item: Row) => {
      const supplierId = String(item.supplier ?? draft.supplier ?? "");
      grouped.set(supplierId, [...(grouped.get(supplierId) ?? []), item]);
    });
    const messages = [...grouped].map(([supplierId, items]) => {
      const supplier = suppliers.find(row => row.id === supplierId);
      const name = supplier?.name ?? (supplierId ? selected?.supplier_name : "") ?? "Sin proveedor";
      const contact = supplierContacts.find(row => row.id === supplierId);
      const phone = String(contact?.whatsapp || contact?.phone || supplier?.whatsapp || supplier?.phone || "");
      const text = supplierQuoteMessage(items.map((item: Row) => {
        const material = catalog.materials.find((row: Row) => row.id === item.material);
        const selectedUnit = catalog.units.find((row: Row) => row.id === item.unit);
        const offer = presentations.find((row: Row) => row.id === item.presentation);
        const packageUnit = catalog.units.find((row: Row) => row.id === offer?.unit_id);
        const planNote = planLines.find((row: Row) => row.id === item.plan_line)?.notes ?? "";
        const note = typeof item.notes === "string" ? item.notes : String(planNote);
        return { name: material?.name ?? "Material",
          packageCount: offer && Number(offer.quantity) > 0 ? Number(item.quantity) / Number(offer.quantity) : undefined,
          packageQuantity: offer?.quantity, packageUnit: packageUnit?.symbol,
          totalQuantity: offer ? undefined : item.quantity, totalUnit: selectedUnit?.symbol, note };
      }));
      return { supplierId, name, phone, text };
    });
    setSupplierMessages(messages);
    setMessageIndex(0);
    setMessageNotice("");
  };
  const copySupplierMessage = async () => {
    const message = String(supplierMessages[messageIndex]?.text ?? "");
    try { await navigator.clipboard.writeText(message); setMessageNotice("Mensaje copiado."); }
    catch { setMessageNotice("No se pudo copiar el mensaje en este dispositivo."); }
  };
  const shareSupplierMessage = async () => {
    const current = supplierMessages[messageIndex];
    if (!current) return;
    const phone = String(current.phone ?? "").replace(/\D/g, "");
    if (phone) {
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(String(current.text ?? ""))}`, "_blank", "noopener,noreferrer");
      return;
    }
    if (navigator.share) {
      try { await navigator.share({ text: String(current.text ?? "") }); setMessageNotice("Selecciona cómo compartir el mensaje."); }
      catch (error) { if ((error as DOMException).name !== "AbortError") setMessageNotice("No se pudo abrir el menú para compartir."); }
    } else {
      await copySupplierMessage();
      setMessageNotice("El proveedor no tiene WhatsApp registrado; el mensaje quedó copiado.");
    }
  };
  const discard = async () => {
    if (!state.busy && (!dirty || await confirmAction("¿Salir de la compra sin guardar los cambios?"))) close();
  };
  const editable = !selected || selected.state === "draft";
  const action = (work: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    void state.run(work).finally(() => { lock.current = false; });
  };
  const save = async () => {
    const updated = await changePurchase(company, "save", { id: selected?.id, revision: selected?.revision, purchase: { ...draft, lines: draft?.lines.map((item: Row) => ({ ...item, ...savedPurchasePricePolicy(item) })) } });
    setSelected(updated);
    setOriginal(JSON.stringify(draft));
    await load();
    return updated;
  };
  const receive = async (document: Row, approved?: Row) => {
    setWarning(null);
    const result = await changePurchase(company, "receive", { id: document.id, revision: document.revision, approved });
    if (result.status) { setWarning(result); return; }
    await Promise.all([load(), onChanged()]);
    close();
  };
  async function confirmReceipt(approved?: Row) {
    if (!draft || !editable || !state.canWrite) return;
    const form = document.getElementById(formId) as HTMLFormElement | null;
    if (!form?.reportValidity()) return;
    if (!approved) {
      const fresh = await readPurchase(company, "preview", draft);
      setProjection(fresh);
      const nextWarning = receiptFundWarning(fresh, canManage);
      if (nextWarning) { setWarning(nextWarning); return; }
    }
    const documentToReceive = selected && !dirty ? selected : await save();
    await receive(documentToReceive, approved);
  }
  const [expensesOpen,setExpensesOpen] = useState(false);
  const addExpense = () => {
    setExpensesOpen(true);
    setDraft(previous => previous && ({...previous,expenses:[...previous.expenses,expense()]}));
  };
  const editItem = (group: "lines" | "expenses", index: number, values: Row) => setDraft(previous => previous && ({
    ...previous, [group]: previous[group].map((item: Row, position: number) => position === index ? { ...item, ...values } : item),
  }));
  const duplicate = draft?.reference?.trim() && documents.some(row => row.id !== selected?.id && row.state !== "cancelled" &&
    (row.supplier_id ?? "") === (draft.supplier ?? "") && row.reference?.trim().toLowerCase() === draft.reference.trim().toLowerCase());
  const visible = [
    ...documents.map(row => ({row, historical: false, status: String(row.state), total: purchaseTotal(row.draft)})),
    ...historical.map(row => ({row, historical: true, status: row.cancelled_count === row.lines.length ? "cancelled" : "received", total: Number(row.total)})),
  ].filter(({row,status}) => (!filter || status === filter) && (!supplierFilter || row.supplier_id === supplierFilter) &&
    (!from || row.received_on >= from) && (!to || row.received_on <= to) &&
    [row.purchase_number, row.supplier_name, row.reference].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    {!create && <section className="catalog purchase-receipts">
      <div className="purchase-filter-row">
        <input type="search" aria-label="Buscar compra" value={query} onChange={event => setQuery(event.target.value)} placeholder="Compra, proveedor o referencia" />
        {state.canWrite && <AppButton iconKey="action.add" onClick={() => { setSelected(null); start(blank(), 0); }}>Nueva compra</AppButton>}
        <div className="commercial-toggle supply-filters" role="group" aria-label="Estado de recepción">
          {Object.entries({"":"Todos",draft:"Borradores",received:"Recibidas",cancelled:"Canceladas"}).map(([value,label])=>
            <button key={value} type="button" className="secondary" aria-pressed={filter === value}
              onClick={()=>setFilter(value)}>{label}</button>)}
        </div>
      </div>
      <AdminFilters active={Boolean(supplierFilter || from || to)} className="commercial-fields"
        onClear={()=>{setSupplierFilter("");setFrom("");setTo("");}}>
          <label>Proveedor<SearchSelect value={supplierFilter} onChange={event => setSupplierFilter(event.target.value)}><option value="">Todos</option>
            {catalog.suppliers.map((item: Row) => <option key={item.id} value={item.id}>{item.name}</option>)}</SearchSelect></label>
          <label>Desde<input type="date" value={from} onChange={event => setFrom(event.target.value)} /></label>
          <label>Hasta<input type="date" value={to} onChange={event => setTo(event.target.value)} /></label>
      </AdminFilters>
      <div className="table-wrap"><ResponsiveTable mobileTable={false} mobileInitiallyExpanded={false} compactRowActions>
        <thead><tr><th>Compra</th><th>Proveedor</th><th>Fecha</th><th>Referencia</th><th>Importe</th><th>Estado</th><th>Acciones</th></tr></thead>
        <tbody>{visible.map(({row,historical,status,total}) => {
          const openRow = () => historical ? onViewHistorical?.(row) : open(row);
          const label = historical && status === "received" && row.cancelled_count > 0 ? "Parcialmente cancelada" : labels[status];
          return <tr key={row.id} className="purchase-receipt-row" onClick={event=>{
            if (matchMedia("(max-width:760px)").matches && event.target instanceof Element &&
              !event.target.closest("button,a,input,summary")) openRow();
          }}>
            <td data-mobile-visible className="purchase-receipt-code" data-sort-value={row.purchase_number ?? ""}><button type="button" className="commercial-link" onClick={openRow}>
              <span className="purchase-mobile-supplier" aria-hidden="true">{row.supplier_name || "Sin proveedor"} · Compra </span>
              {row.purchase_number != null ? `#${row.purchase_number}` : "Compra histórica"}</button></td>
            <td className="purchase-receipt-provider">{row.supplier_name || "Sin proveedor"}</td><td className="purchase-receipt-date" data-mobile-visible data-sort-value={row.received_on}>{adminDate(row.received_on)}</td><td data-mobile-visible className={row.reference ? "purchase-receipt-reference" : "purchase-empty-reference"}>{row.reference}</td>
            <td className="purchase-receipt-total" data-mobile-visible data-sort-value={total}>{money(total, row.currency)}</td>
            <td className="purchase-receipt-status" data-mobile-visible><span data-purchase-status={status}>{label}</span></td>
            <td><AppButton type="button" className="secondary catalog-icon-button" iconKey="action.expand" aria-label="Abrir compra" title="Abrir compra" onClick={openRow}/></td>
          </tr>;
        })}</tbody>
      </ResponsiveTable></div>
      {!visible.length && <p className="empty">{state.busy ? "Consultando compras." : "No hay compras para estos filtros."}</p>}
    </section>}
    {state.error && !draft && <p className="error" role="alert">{state.error}</p>}
    {draft && <div className="overlay commercial-overlay"><section className="modal commercial-dialog purchase-capture purchase-receipt-dialog" data-navigation-dirty={dirty} role="dialog" aria-modal="true" aria-label="Compra de proveedor">
      <header className="commercial-header">
        <div className="purchase-receipt-heading"><h2>{selected ? `Compra #${selected.purchase_number}` : "Nueva compra"}</h2>
          <span data-purchase-status={selected?.state ?? "draft"}>{labels[selected?.state ?? "draft"]}</span></div>
        <div className="purchase-receipt-header-actions">
          <AppButton type="button" className="secondary purchase-message-button" iconKey="action.message" aria-label="Mensaje al proveedor" title="Mensaje al proveedor" disabled={!draft.lines.some((item: Row) => item.material)} onClick={openSupplierMessages}>
            Mensaje al proveedor
          </AppButton>
          <AppButton type="button" className="secondary catalog-icon-button" iconKey="action.cancel" aria-label="Cerrar" disabled={state.busy} onClick={() => void discard()} />
        </div>
      </header>
      <div className="commercial-body" data-admin-scroll ref={receiptBody}>
        {state.error && <p className="error" role="alert">{state.error}</p>}
        <form id={formId} className="purchase-receipt-form" data-dirty-managed onSubmit={event => { event.preventDefault(); action(async () => { await save(); }); }}>
          <section className="purchase-receipt-general" aria-label="Datos generales">
          <h3>Datos generales</h3>
          <div className="purchase-receipt-general-row">
            <small>Proveedor: {suppliers.find(row => row.id === draft.supplier)?.name ?? selected?.supplier_name ?? "Sin proveedor"}</small>
            <fieldset className="commercial-fields" disabled={state.busy || !editable || !state.canWrite}>
              <label>Fecha<input type="date" required value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} /></label>
            </fieldset>
          </div>
          <details className="commercial-details" onInvalid={event => { event.currentTarget.open = true; }}><summary>Referencia, moneda y observaciones</summary>
          <fieldset className="commercial-fields" disabled={state.busy || !editable || !state.canWrite}>
            <label>Referencia del proveedor<input value={draft.reference} maxLength={250} onChange={event => setDraft({ ...draft, reference: event.target.value })} /></label>
            <label>Moneda<input required value={draft.currency} pattern="[A-Z]{3}" maxLength={3}
              onChange={event => setDraft({ ...draft, currency: event.target.value.toUpperCase(), exchange_rate: "" })} /></label>
            {draft.currency !== currency && <label>Tipo de cambio a {currency}<input required type="number" min="0.00000001" step="any" value={draft.exchange_rate}
              onChange={event => setDraft({ ...draft, exchange_rate: event.target.value })} /></label>}
            <label>Observaciones<textarea value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} /></label>
          </fieldset>
          </details>
          </section>
          {duplicate && <p role="status">Ya existe una compra de este proveedor con la misma referencia.</p>}
          <section aria-label="Materiales">
            <h3>Materiales <span className="purchase-material-count">{draft.lines.filter((item: Row) => item.material).length}</span></h3>
            {draft.lines.map((item: Row, index: number) => {
              const material = catalog.materials.find((candidate: Row) => candidate.id === item.material);
              const base = catalog.units.find((candidate: Row) => candidate.id === material?.unit_id);
              const offers=presentations.filter(offer=>offer.raw_material_id===item.material && (!draft.supplier || offer.supplier_id===draft.supplier));
              return <div key={index} hidden={activeLine !== index} onInvalid={event => {
                if (activeLine !== index) { event.preventDefault(); focusLine(index); }
              }}>
              <fieldset className="purchase-line-grid" disabled={state.busy || !editable || !state.canWrite}>
                <label className="purchase-line-material">Material<SearchSelect id={"purchase-material-" + index} required value={item.material} onChange={event => {
                  const materialId = event.target.value;
                  editItem("lines", index, { material: materialId, unit: catalog.materials.find((candidate: Row) => candidate.id === materialId)?.unit_id ?? "", presentation: "" });
                }}><option value="">Seleccionar</option>{catalog.materials.map((candidate: Row) =>
                  <option key={candidate.id} value={candidate.id}>{[candidate.sku,candidate.name].filter(Boolean).join(" · ")}</option>)}</SearchSelect></label>
                <label className="purchase-line-supplier">Proveedor de la compra<SearchSelect value={draft.supplier} onChange={event => {
                  const supplier = event.target.value;
                  if (supplier !== draft.supplier) setDraft({ ...draft, supplier, lines: draft.lines.map((entry: Row) => ({ ...entry, presentation: "" })) });
                }}><option value="">Sin proveedor</option>{suppliers.map(row =>
                  <option key={row.id} value={row.id}>{row.name}</option>)}</SearchSelect></label>
                <label className="purchase-line-presentation">Presentación<SearchSelect value={item.presentation} onChange={event=>{
                  const offer=offers.find(candidate=>candidate.id===event.target.value);
                  const price=prices.find(candidate=>candidate.presentation_id===offer?.id && candidate.currency===draft.currency);
                  editItem("lines",index,{presentation:offer?.id??"",...(offer?{unit:offer.unit_id,quantity:String(offer.quantity)}:{}),
                    ...(price&&Number(offer?.quantity)>0?{unit_price:String(Number(price.amount)/Number(offer?.quantity))}:{})});
                }}><option value="">Sin presentación</option>{offers.map(offer=><option key={offer.id} value={offer.id}>{offer.name}</option>)}</SearchSelect></label>
                <label className="purchase-line-unit">Unidad de medida<SearchSelect required value={item.unit} onChange={event => editItem("lines", index, { unit: event.target.value })}>
                  <option value="">Seleccionar</option>{catalog.units.filter((unit: Row) => !base || unit.dimension === base.dimension).map((unit: Row) =>
                    <option key={unit.id} value={unit.id}>{unit.name}</option>)}</SearchSelect></label>
                <PurchaseAmounts quantity={item.quantity} price={item.unit_price} discount={item.discount} required currency={draft.currency}
                  onQuantity={value => editItem("lines", index, { quantity: value })}
                  onPrice={value => editItem("lines", index, { unit_price: value })}
                  onDiscount={value => editItem("lines", index, { discount: value })}/>
                {(() => {
                  if (!item.material || !item.unit || !draft.supplier) return null;
                  const quantity = Number(item.quantity), unitPrice = Number(item.unit_price), discount = Number(item.discount || 0);
                  const pack = item.presentation ? offers.find(candidate => candidate.id === item.presentation)
                    : offers.find(candidate => candidate.unit_id === item.unit && Number(candidate.quantity) === 1);
                  const current = pack ? prices.find(candidate => candidate.presentation_id === pack.id && candidate.currency === draft.currency) : undefined;
                  const next = quantity > 0 && Number.isFinite(unitPrice) ? ((quantity * unitPrice - discount) / quantity) * Number(pack?.quantity ?? 1) : null;
                  if (next == null || !Number.isFinite(next)) return null;
                  const unit = catalog.units.find((row: Row) => row.id === (pack?.unit_id ?? item.unit))?.symbol ?? "";
                  const packageLabel = pack?.name ?? `1 ${unit}`;
                  const format = (value: number) => new Intl.NumberFormat("es-GT", { style: "currency", currency: draft.currency, minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);
                  if (!current) return <small className="purchase-price-comparison" data-change="new">Nuevo precio: {format(next)} · {packageLabel} ({unit})</small>;
                  const difference = next - Number(current.amount);
                  const percentage = Number(current.amount) === 0 ? null : difference / Number(current.amount) * 100;
                  return <small className="purchase-price-comparison" data-change={Math.abs(difference) < 0.00005 ? "same" : difference < 0 ? "down" : "up"}>
                    Precio vigente: {format(Number(current.amount))} · Nuevo: {format(next)} · Variación: {difference > 0 ? "+" : ""}{format(difference)}{percentage == null ? "" : ` (${percentage > 0 ? "+" : ""}${percentage.toLocaleString("es-GT", { maximumFractionDigits: 2 })}%)`} · {packageLabel} ({unit})
                  </small>;
                })()}
                <label className="check-label purchase-price-update"><input type="checkbox" disabled={!draft.supplier}
                  checked={purchasePricePolicy(item) === "update"} onChange={event => editItem("lines", index, { price_policy: event.target.checked ? "update" : "keep" })}/>
                  Actualizar precio vigente del material</label>
                <fieldset className="purchase-line-note" disabled={state.busy || !editable || !state.canWrite}>
                  <label>Nota para el proveedor<textarea maxLength={2000} value={item.notes ?? planLines.find((row: Row) => row.id === item.plan_line)?.notes ?? ""}
                    onChange={event => editItem("lines", index, { notes: event.target.value })}/></label>
                </fieldset>
              </fieldset>
              <details className="commercial-details"><summary>Referencias comerciales</summary>
                {material && <PurchasePriceHistory company={company} material={material.id} name={material.name} />}
                {canManage && editable && activeLine === index && <PurchaseSupplierPicker company={company} onSupplier={async supplier => {
                  const next = await operation(company, "inventory");
                  setExtraSuppliers(next.suppliers ?? []);
                  setDraft(current => current && ({ ...current, supplier, lines: current.lines.map((entry: Row) => ({ ...entry, presentation: "" })) }));
                }} />}
              </details>
              <div className="purchase-line-editor-actions">
                <AppButton type="button" className="secondary" iconKey="action.cancel" onClick={() => {
                  if (lineEditSnapshot) setDraft(lineEditSnapshot);
                  setActiveLine(null);
                  setLineEditSnapshot(null);
                }}>Cancelar</AppButton>
                <AppButton type="button" iconKey="action.confirm" onClick={() => {
                  setActiveLine(null);
                  setLineEditSnapshot(null);
                }}>Aceptar</AppButton>
              </div>
              </div>;
            })}
          </section>
          <PurchaseCapturedLines receipt editable={editable && state.canWrite && !state.busy} lines={draft.lines.flatMap((item: Row, index: number) =>
            item.material ? [{ key: index, material: catalog.materials.find((row: Row) => row.id === item.material)?.name ?? "Material inactivo",
              supplier: suppliers.find(row => row.id === draft.supplier)?.name ?? "", quantity: item.quantity, price: item.unit_price, unit: catalog.units.find((row: Row)=>row.id===item.unit)?.symbol, currency: draft.currency,
              total: purchaseLineTotal(item.quantity, item.unit_price, item.discount) }] : [])}
            onEdit={key => { setLineEditSnapshot(draft); focusLine(Number(key)); }} onRemove={key => {
              const remaining = draft.lines.filter((_: Row, index: number) => index !== key);
              setDraft({ ...draft, lines: remaining.length ? remaining : [line()] });
              setActiveLine(remaining.length ? null : 0);
            }} />
          {editable && state.canWrite && <AppButton type="button" className="secondary purchase-capture-add" iconKey="action.add"
            disabled={state.busy || draft.lines.length >= 100} onClick={() => {
              const blankIndex = draft.lines.findIndex((item: Row) => !item.material);
              if (blankIndex >= 0) { setLineEditSnapshot(draft); focusLine(blankIndex); return; }
              setLineEditSnapshot(draft);
              setDraft({ ...draft, lines: [...draft.lines, line()] });
              focusLine(draft.lines.length);
            }}>Agregar línea</AppButton>}
          <div className="purchase-expenses">
          <details className="commercial-details" open={expensesOpen && draft.expenses.length > 0}
            onToggle={event=>setExpensesOpen(event.currentTarget.open)} onInvalid={()=>setExpensesOpen(true)}>
            <summary>Gastos adicionales{draft.expenses.length ? ` · ${draft.expenses.length}` : ""}</summary>
          <fieldset disabled={state.busy || !editable || !state.canWrite}>
            {draft.expenses.map((item: Row,index: number) => <div className="commercial-fields purchase-expense-row" key={index}>
              <label>Concepto<input required value={item.concept} maxLength={200} onChange={event => editItem("expenses",index,{concept:event.target.value})} /></label>
              <label>Importe<input required type="number" min=".01" step=".01" value={item.amount} onChange={event => editItem("expenses",index,{amount:event.target.value})} /></label>
              <label>Fondo<SearchSelect value={item.fund} onChange={event => editItem("expenses",index,{fund:event.target.value})}>
                <option value="">Seleccionar</option>{funds.filter(fund => fund.active).map(fund => <option key={fund.id} value={fund.id}>{fund.fund_name}</option>)}
              </SearchSelect></label>
              <label>Observaciones<input value={item.notes} onChange={event => editItem("expenses",index,{notes:event.target.value})} /></label>
              <label className="check-label"><input type="checkbox" checked={item.acquisition} onChange={event => editItem("expenses",index,{acquisition:event.target.checked})} /> Incorporar al costo de adquisición</label>
              {editable && <AppButton type="button" className="secondary" iconKey="action.delete" onClick={() => setDraft({ ...draft, expenses:draft.expenses.filter((_:Row,i:number)=>i!==index) })}>Quitar gasto</AppButton>}
            </div>)}
            {editable && state.canWrite && <AppButton type="button" className="secondary purchase-expense-add" iconKey="action.add"
              disabled={state.busy || draft.expenses.length>=100} onClick={addExpense}>Agregar gasto</AppButton>}
          </fieldset></details>
          </div>

          {editable && projection && <details className="commercial-details purchase-receipt-impact">
            <summary>Afectación de fondos
              {receiptDeficit(projection.funds) > 0 && <span data-fund-tone="negative">Faltante total {money(receiptDeficit(projection.funds), currency)}</span>}
            </summary>
            <ReceiptFundCards rows={projection.funds.filter((row: Row) => Number(row.amount) !== 0)} />
            {projection.issues.map((issue: Row,index:number) => <p key={index}>{[issue.sku,issue.name,issue.type,issue.reason].filter(Boolean).join(" · ")}</p>)}
          </details>}
        </form>
        {selected?.state !== "cancelled" && selected && state.canWrite && <details className="commercial-details">
          <summary>Anulación</summary>
          <label>Motivo de anulación<input value={reason} maxLength={500} onChange={event => setReason(event.target.value)} /></label>
          <AppButton className="secondary" disabled={state.busy || reason.trim().length<5}
          onClick={() => action(async () => {
            if (!await confirmAction("¿Anular esta compra?")) return;
            await changePurchase(company,"cancel",{ id:selected.id,revision:selected.revision,reason });
            await Promise.all([load(),onChanged()]);close();
          })}>Anular compra</AppButton>
        </details>}
      </div>
      <footer className="commercial-footer">
        <strong className="purchase-capture-tally"><span>{draft.lines.filter((item: Row) => item.material).length} líneas</span><span>Total {money(purchaseTotal(draft), draft.currency)}</span></strong>
        {editable && state.canWrite && <>
          <AppButton type="submit" form={formId} className="secondary purchase-receipt-save" disabled={state.busy}>Guardar</AppButton>
          <button ref={receiveButton} type="button" disabled={state.busy || warningOpen}
            className="purchase-receipt-confirm" onClick={() => action(() => confirmReceipt())}>Confirmar recepción</button>
        </>}
      </footer>
    </section></div>}
    {draft && <dialog ref={supplierMessageDialog} className="supplier-message-dialog" aria-labelledby="supplier-message-title"
      onCancel={event => { event.preventDefault(); setSupplierMessages([]); }}>
      <header><div><h2 id="supplier-message-title">Mensaje al proveedor</h2>
        <small>{supplierMessages[messageIndex]?.name ?? "Proveedor"}</small></div>
        <AppButton type="button" className="secondary catalog-icon-button" iconKey="action.cancel" aria-label="Cerrar mensaje" onClick={() => setSupplierMessages([])}/>
      </header>
      {supplierMessages.length > 1 && <label className="supplier-message-provider">Proveedor<SearchSelect value={String(messageIndex)} onChange={event=>{setMessageIndex(Number(event.target.value));setMessageNotice("");}}>
        {supplierMessages.map((entry: Row,index:number)=><option key={entry.supplierId || index} value={index}>{entry.name}</option>)}
      </SearchSelect></label>}
      <div className="supplier-message-body"><label>Mensaje editable<textarea aria-label="Mensaje para el proveedor" value={String(supplierMessages[messageIndex]?.text ?? "")}
        onChange={event=>{setMessageNotice("");setSupplierMessages(current=>current.map((entry,index)=>index===messageIndex?{...entry,text:event.target.value}:entry));}}/></label>
        {messageNotice && <p role="status">{messageNotice}</p>}
      </div>
      <footer><AppButton type="button" className="secondary" iconKey="action.copy" onClick={()=>void copySupplierMessage()}>Copiar mensaje</AppButton>
        <AppButton type="button" onClick={()=>void shareSupplierMessage()}><Share2 size={16} aria-hidden="true"/>Compartir por WhatsApp</AppButton>
      </footer>
    </dialog>}
    {draft && warning && <dialog ref={warningDialog} className="purchase-receipt-warning" aria-labelledby={warningTitleId}
      onCancel={event => { event.preventDefault(); if (!state.busy) { setWarning(null); setCapitalizing(false); } }}>
      <h2 id={warningTitleId}>{capitalizing ? "Capitalizar fondos" : warning.status === "invalid" ? "Clasificación o fondos pendientes" : "Fondos insuficientes"}</h2>
      {state.error && <p role="alert" className="error">{state.error}</p>}
      {warning.status === "insufficient" && !capitalizing && <p>La recepción dejará en negativo los fondos indicados.</p>}
      {!capitalizing && <>
        <ReceiptFundCards rows={warning.projection.funds.filter((row: Row) => Number(row.amount) !== 0 || Number(row.deficit) > 0)} />
          {warning.projection.issues.map((issue:Row,index:number) => <div key={index}>
            <p>{[issue.sku,issue.name,issue.type,issue.reason].filter(Boolean).join(" · ")}</p>
            {canManage && issue.material && <label>Corregir clasificación<SearchSelect value="" disabled={state.busy} onChange={event=>{
              const type=event.target.value;
              if(type)action(async()=>{
                await changePurchase(company,"configure",{material:issue.material,type});
                await load();setWarning(null);
              });
            }}><option value="">Seleccionar un tipo con fondo activo</option>
              {types.filter(type=>funds.some(fund=>fund.id===type.purchase_fund_id&&fund.active)).map(type=>
                <option key={type.id} value={type.id}>{type.name}</option>)}
            </SearchSelect></label>}
          </div>)}
        {receiptDeficit(warning.projection.funds) > 0 && <p data-fund-tone="negative"><strong>Faltante total {money(receiptDeficit(warning.projection.funds), currency)}</strong></p>}
      </>}
          {capitalizing ? <form className="commercial-fields" onSubmit={event=>{
            event.preventDefault();
            const details = Object.fromEntries(new FormData(event.currentTarget));
            action(async()=>{
              await keyedRequest(company,"capitalize_funds",{...details,lines:warning.projection.funds.filter((row:Row)=>Number(capital[row.id])>0)
                .map((row:Row)=>({fund_key:row.fund_key,currency:row.currency,amount:capital[row.id]}))});
              setWarning(null);setCapitalizing(false);
              setProjection(await readPurchase(company,"preview",draft));
            });
          }}>
            <label>Fecha<input name="date" type="date" required defaultValue={today()} /></label>
            <label>Concepto<input name="description" required defaultValue={selected ? `Capital para compra #${selected.purchase_number}` : "Capital para nueva compra"} /></label>
            {warning.projection.funds.filter((row:Row)=>Number(row.deficit)>0).map((row:Row)=><label key={row.id}>{row.fund_name}
              <input type="number" min="0" step=".01" value={capital[row.id]??""} onChange={event=>setCapital({...capital,[row.id]:event.target.value})} /></label>)}
            <div className="purchase-warning-actions">
              <AppButton type="button" className="secondary" disabled={state.busy} onClick={() => setCapitalizing(false)}>Volver</AppButton>
              <AppButton type="submit" disabled={state.busy||!Object.values(capital).some(value=>Number(value)>0)}>Confirmar capitalización</AppButton>
            </div>
          </form> : <div className="purchase-warning-actions">
            <AppButton type="button" className="secondary" disabled={state.busy} onClick={() => setWarning(null)}>Cancelar</AppButton>
            {warning.can_approve && <AppButton type="button" className="secondary" disabled={state.busy} onClick={() => {
              setCapital(Object.fromEntries(warning.projection.funds.filter((row: Row) => Number(row.deficit) > 0)
                .map((row: Row) => [row.id, String(row.deficit)])));
              setCapitalizing(true);
            }}>Capitalizar fondos</AppButton>}
            {warning.can_approve && <AppButton type="button" disabled={state.busy} onClick={() => action(() => confirmReceipt(warning.deficits))}>Confirmar con saldo negativo</AppButton>}
          </div>}

    </dialog>}
  </>;
}

function purchaseTotal(draft: Row) {
  return draft.lines.reduce((sum:number,item:Row)=>sum+(purchaseLineTotal(item.quantity, item.unit_price, item.discount) ?? 0),0)+draft.expenses.reduce((sum:number,item:Row)=>sum+Number(item.amount||0),0);
}
