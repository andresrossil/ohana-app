import "./purchase-capture.css";
import PurchaseAmounts from "./PurchaseAmounts";
import PurchaseCapturedLines from "./PurchaseCapturedLines";
import { purchaseLineTotal, purchasePricePolicy, savedPurchasePricePolicy } from "./purchase-line-model";
import PurchasePriceHistory from "./PurchasePriceHistory";
import PurchaseSupplierPicker from "./PurchaseSupplierPicker";
import "./commercial-compact.css";
import "./sales-worklist.css";
import "./supply-planning.css";
import { useEffect, useRef, useState } from "react";
import { AppButton } from "./AppIcon";
import { request } from "./commerce";
import { keyedRequest, operation, money, today, useOperation, type Row } from "./operations";
import SearchSelect from "./SearchSelect";
import ResponsiveTable from "./ResponsiveTable";
import { confirmAction } from "./ConfirmDialog";
import { supabase } from "./client";

const readPurchase = (company: string, action: string, data: Row = {}) =>
  request("manage_purchase", { p_company: company, p_action: action, p_data: data });
const changePurchase = (company: string, action: string, data: Row) =>
  keyedRequest(company, "manage_purchase", data, action);
const line = () => ({ material: "", presentation: "", unit: "", quantity: "1", unit_price: "0", discount: "0", price_policy: "keep" });
const expense = () => ({ concept: "", amount: "", fund: "", notes: "", acquisition: false });
const labels: Record<string,string> = { draft: "Borrador", received: "Recibida", cancelled: "Cancelada" };

export function PurchaseFundImpact({ rows }: { rows: Row[] }) {
  return <ResponsiveTable showAllMobileFields>
    <thead><tr><th>Fondo</th><th>Saldo actual</th><th>Importe</th><th>Proyectado</th><th>Faltante</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.id}>
      <td>{row.fund_name}</td>
      {["balance", "amount", "projected", "deficit"].map(field => <td key={field} data-sort-value={row[field]}
        className={Number(row[field]) < 0 || field === "deficit" && Number(row[field]) > 0 ? "fund-amount-negative" : undefined}>
        {money(row[field], row.currency)}
      </td>)}
    </tr>)}</tbody>
  </ResponsiveTable>;
}

export default function PurchaseFunds({ company, currency, catalog, onChanged, canManage, create, onClose, catalogVersion, initialId,onInitialOpen }: {
  company: string; currency: string; catalog: Row; canManage: boolean; create?: boolean; catalogVersion?: number;
  onChanged: () => Promise<void>; onClose?: () => void; initialId?:string; onInitialOpen?:()=>void;
}) {
  const state = useOperation(company, "inventory");
  const [documents, setDocuments] = useState<Row[]>([]);
  const [funds, setFunds] = useState<Row[]>([]);
  const [presentations,setPresentations]=useState<Row[]>([]);
  const [prices,setPrices]=useState<Row[]>([]);
  const [types, setTypes] = useState<Row[]>([]);
  const [selected, setSelected] = useState<Row | null>(null);
  const [draft, setDraft] = useState<Row | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [projection, setProjection] = useState<Row | null>(null);
  const [warning, setWarning] = useState<Row | null>(null);
  const [newFund,setNewFund]=useState("");
  const [config, setConfig] = useState(false);
  const [supplierFilter, setSupplierFilter] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [capitalizing, setCapitalizing] = useState(false);
  const [capital, setCapital] = useState<Record<string,string>>({});
  const lock = useRef(false);
  const [original, setOriginal] = useState("");
  const [activeLine, setActiveLine] = useState<number | null>(null);
  const [extraSuppliers, setExtraSuppliers] = useState<Row[]>([]);
  const suppliers = [...new Map<string, Row>([...catalog.suppliers, ...extraSuppliers].map(row => [row.id, row])).values()];
  const dirty = !!draft && JSON.stringify(draft) !== original;
  const start = (data: Row, active: number | null) => {
    setDraft(data);
    setOriginal(JSON.stringify(data));
    setActiveLine(active);
    state.setError("");
  };
  const focusLine = (index: number) => {
    setActiveLine(index);
    requestAnimationFrame(() => document.getElementById("purchase-material-" + index)?.focus());
  };
  const blank = () => ({ supplier: "", reference: "", date: today(), currency, exchange_rate: "1", notes: "", lines: [line()], expenses: [] });
  async function load() {
    const [rows, configuration, materialTypes] = await Promise.all([
      readPurchase(company, "list"), readPurchase(company, "configuration"),
      supabase.from("material_types").select("*").eq("company_id", company).order("name"),
    ]);
    if (materialTypes.error) throw materialTypes.error;
    setDocuments(rows); setFunds(configuration); setTypes(materialTypes.data);
  }
  useEffect(() => { void state.run(load); }, [company, catalogVersion]);
  useEffect(() => {
    let active=true;
    void Promise.all([
      supabase.from("presentations").select("id,name,raw_material_id,supplier_id,unit_id,quantity").eq("company_id",company).eq("active",true),
      supabase.from("price_history").select("presentation_id,amount,currency,effective_on").eq("company_id",company)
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
  const close = () => { setDraft(null); setSelected(null); setWarning(null); setCapitalizing(false); onClose?.(); };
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
  const editItem = (group: "lines" | "expenses", index: number, values: Row) => setDraft(previous => previous && ({
    ...previous, [group]: previous[group].map((item: Row, position: number) => position === index ? { ...item, ...values } : item),
  }));
  const duplicate = draft?.reference?.trim() && documents.some(row => row.id !== selected?.id && row.state !== "cancelled" &&
    (row.supplier_id ?? "") === (draft.supplier ?? "") && row.reference?.trim().toLowerCase() === draft.reference.trim().toLowerCase());
  const visible = documents.filter(row => (!filter || row.state === filter) && (!supplierFilter || row.supplier_id === supplierFilter) &&
    (!from || row.received_on >= from) && (!to || row.received_on <= to) &&
    [row.purchase_number, row.supplier_name, row.reference].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    {!create && <section className="catalog">
      <div className="sales-worklist-header"><h2>Compras</h2><div className="actions">
        {state.canWrite && <AppButton iconKey="action.add" onClick={() => { setSelected(null); start(blank(), 0); }}>Nueva compra</AppButton>}
        {canManage && <AppButton className="secondary" onClick={() => setConfig(!config)}>Tipos y fondos</AppButton>}
      </div></div>
      <div className="commercial-fields">
        <label>Buscar<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Compra, proveedor o referencia" /></label>
        <label>Estado<SearchSelect value={filter} onChange={event => setFilter(event.target.value)}><option value="">Todos</option>
          {Object.entries(labels).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</SearchSelect></label>
        <label>Proveedor<SearchSelect value={supplierFilter} onChange={event => setSupplierFilter(event.target.value)}><option value="">Todos</option>
          {catalog.suppliers.map((item: Row) => <option key={item.id} value={item.id}>{item.name}</option>)}</SearchSelect></label>
        <label>Desde<input type="date" value={from} onChange={event => setFrom(event.target.value)} /></label>
        <label>Hasta<input type="date" value={to} onChange={event => setTo(event.target.value)} /></label>
      </div>
      <ResponsiveTable showAllMobileFields>
        <thead><tr><th>Compra</th><th>Proveedor</th><th>Fecha</th><th>Referencia</th><th>Importe</th><th>Estado</th></tr></thead>
        <tbody>{visible.map(row => <tr key={row.id}>
          <td data-sort-value={row.purchase_number}><button type="button" className="commercial-link" onClick={() => open(row)}>#{row.purchase_number}</button></td>
          <td>{row.supplier_name || "—"}</td><td>{row.received_on}</td><td>{row.reference || "—"}</td>
          <td>{money(purchaseTotal(row.draft), row.currency)}</td><td data-mobile-visible>{labels[row.state]}</td>
        </tr>)}</tbody>
      </ResponsiveTable>
    </section>}
    {config && <section className="catalog commercial-fields">
      <h3>Tipos de materiales y fondos</h3>
      <AppButton className="secondary" disabled={state.busy} onClick={() => action(async () => { await changePurchase(company, "configure", {}); await load(); })}>Cargar fondos existentes</AppButton>
      <label>Nuevo fondo<input value={newFund} maxLength={100} onChange={event=>setNewFund(event.target.value)} /></label>
      <AppButton type="button" className="secondary" disabled={state.busy||!newFund.trim()} onClick={()=>action(async()=>{
        await changePurchase(company,"configure",{create_fund:newFund.trim()});setNewFund("");await load();
      })}>Crear fondo en cero</AppButton>
      {types.map(type => <label key={type.id}>{type.name}<SearchSelect value={type.purchase_fund_id ?? ""} disabled={state.busy} onChange={event => {
        const fund = event.target.value;
        if (fund) action(async () => { await changePurchase(company, "configure", { type: type.id, fund }); await load(); });
      }}><option value="">Sin fondo asociado</option>{funds.map(fund =>
        <option key={fund.id} value={fund.id} disabled={!fund.active}>{fund.fund_name}{fund.active ? "" : " · Inactivo"}</option>
      )}</SearchSelect></label>)}
      {funds.map(fund => <label className="check-label" key={fund.id}><input type="checkbox" checked={fund.active} disabled={state.busy}
        onChange={event => { const active = event.target.checked; action(async () => { await changePurchase(company, "configure", { fund: fund.id, active }); await load(); }); }} />
        {fund.fund_name} activo</label>)}
    </section>}
    {state.error && !draft && <p className="error" role="alert">{state.error}</p>}
    {draft && <div className="overlay commercial-overlay"><section className="modal commercial-dialog purchase-capture" data-navigation-dirty={dirty} role="dialog" aria-modal="true" aria-label="Compra de proveedor">
      <header className="commercial-header"><h2>{selected ? `Compra #${selected.purchase_number} · ${labels[selected.state]}` : "Nueva compra"}</h2>
        <AppButton className="secondary" aria-label="Cerrar" disabled={state.busy} onClick={() => void discard()}>×</AppButton></header>
      <div className="commercial-body">
        {state.error && <p className="error" role="alert">{state.error}</p>}
        <form id="purchase-fund-document" data-dirty-managed onSubmit={event => { event.preventDefault(); action(async () => { await save(); }); }}>
          <fieldset className="commercial-fields" disabled={state.busy || !editable || !state.canWrite}>
            <label>Fecha<input type="date" required value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} /></label>
          </fieldset>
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
          {duplicate && <p role="status">Ya existe una compra de este proveedor con la misma referencia.</p>}
          <section aria-label="Materiales">
            <h3>Materiales</h3>
            {draft.lines.map((item: Row, index: number) => {
              const material = catalog.materials.find((candidate: Row) => candidate.id === item.material);
              const base = catalog.units.find((candidate: Row) => candidate.id === material?.unit_id);
              const offers=presentations.filter(offer=>offer.raw_material_id===item.material && (!draft.supplier || offer.supplier_id===draft.supplier));
              return <div key={index} hidden={activeLine !== index} onInvalid={event => {
                if (activeLine !== index) { event.preventDefault(); focusLine(index); }
              }}>
              <fieldset className="purchase-line-grid" disabled={state.busy || !editable || !state.canWrite}>
                <label>Material<SearchSelect id={"purchase-material-" + index} required value={item.material} onChange={event => {
                  const materialId = event.target.value;
                  editItem("lines", index, { material: materialId, unit: catalog.materials.find((candidate: Row) => candidate.id === materialId)?.unit_id ?? "", presentation: "" });
                }}><option value="">Seleccionar</option>{catalog.materials.map((candidate: Row) =>
                  <option key={candidate.id} value={candidate.id}>{[candidate.sku,candidate.name].filter(Boolean).join(" · ")}</option>)}</SearchSelect></label>
                <label>Proveedor de la compra<SearchSelect value={draft.supplier} onChange={event => {
                  const supplier = event.target.value;
                  if (supplier !== draft.supplier) setDraft({ ...draft, supplier, lines: draft.lines.map((entry: Row) => ({ ...entry, presentation: "" })) });
                }}><option value="">Sin proveedor</option>{suppliers.map(row =>
                  <option key={row.id} value={row.id}>{row.name}</option>)}</SearchSelect></label>
                <label>Presentación<SearchSelect value={item.presentation} onChange={event=>{
                  const offer=offers.find(candidate=>candidate.id===event.target.value);
                  const price=prices.find(candidate=>candidate.presentation_id===offer?.id && candidate.currency===draft.currency);
                  editItem("lines",index,{presentation:offer?.id??"",...(offer?{unit:offer.unit_id,quantity:String(offer.quantity)}:{}),
                    ...(price&&Number(offer?.quantity)>0?{unit_price:String(Number(price.amount)/Number(offer?.quantity))}:{})});
                }}><option value="">Sin presentación</option>{offers.map(offer=><option key={offer.id} value={offer.id}>{offer.name}</option>)}</SearchSelect></label>
                <label>UM<SearchSelect required value={item.unit} onChange={event => editItem("lines", index, { unit: event.target.value })}>
                  <option value="">Seleccionar</option>{catalog.units.filter((unit: Row) => !base || unit.dimension === base.dimension).map((unit: Row) =>
                    <option key={unit.id} value={unit.id}>{unit.name}</option>)}</SearchSelect></label>
                <PurchaseAmounts quantity={item.quantity} price={item.unit_price} discount={item.discount} required currency={draft.currency}
                  onQuantity={value => editItem("lines", index, { quantity: value })}
                  onPrice={value => editItem("lines", index, { unit_price: value })}
                  onDiscount={value => editItem("lines", index, { discount: value })}/>
              </fieldset>
              <details className="commercial-details"><summary>Referencias comerciales</summary>
                {material && <PurchasePriceHistory company={company} material={material.id} name={material.name} />}
                {canManage && editable && activeLine === index && <PurchaseSupplierPicker company={company} onSupplier={async supplier => {
                  const next = await operation(company, "inventory");
                  setExtraSuppliers(next.suppliers ?? []);
                  setDraft(current => current && ({ ...current, supplier, lines: current.lines.map((entry: Row) => ({ ...entry, presentation: "" })) }));
                }} />}
              </details>
              {editable && state.canWrite && <fieldset className="purchase-price-actions" disabled={state.busy}>
                <label className="check-label"><input type="checkbox" disabled={!draft.supplier}
                  checked={purchasePricePolicy(item) === "update"} onChange={event => editItem("lines", index, { price_policy: event.target.checked ? "update" : "keep" })}/>
                  Actualizar maestro al recibir</label>
                <label className="check-label"><input type="checkbox" checked={purchasePricePolicy(item) === "exceptional"}
                  onChange={event => editItem("lines", index, { price_policy: event.target.checked ? "exceptional" : "keep" })}/> Precio excepcional</label>
              </fieldset>}
              <AppButton type="button" className="secondary" onClick={() => setActiveLine(null)}>Contraer línea</AppButton>
              </div>;
            })}
          </section>
          <PurchaseCapturedLines editable={editable && state.canWrite && !state.busy} lines={draft.lines.flatMap((item: Row, index: number) =>
            item.material ? [{ key: index, material: catalog.materials.find((row: Row) => row.id === item.material)?.name ?? "Material inactivo",
              supplier: suppliers.find(row => row.id === draft.supplier)?.name ?? "", quantity: item.quantity, currency: draft.currency,
              total: purchaseLineTotal(item.quantity, item.unit_price, item.discount) }] : [])}
            onEdit={key => focusLine(Number(key))} onRemove={key => {
              const remaining = draft.lines.filter((_: Row, index: number) => index !== key);
              setDraft({ ...draft, lines: remaining.length ? remaining : [line()] });
              setActiveLine(remaining.length ? null : 0);
            }} />
          {editable && state.canWrite && <AppButton type="button" className="secondary purchase-capture-add" iconKey="action.add"
            disabled={state.busy || draft.lines.length >= 100} onClick={() => {
              const blankIndex = draft.lines.findIndex((item: Row) => !item.material);
              if (blankIndex >= 0) { focusLine(blankIndex); return; }
              setDraft({ ...draft, lines: [...draft.lines, line()] });
              focusLine(draft.lines.length);
            }}>Agregar línea</AppButton>}
          <fieldset disabled={state.busy || !editable || !state.canWrite}>
            <legend>Gastos adicionales</legend>
            {draft.expenses.map((item: Row,index: number) => <div className="commercial-fields" key={index}>
              <label>Concepto<input required value={item.concept} maxLength={200} onChange={event => editItem("expenses",index,{concept:event.target.value})} /></label>
              <label>Importe<input required type="number" min=".01" step=".01" value={item.amount} onChange={event => editItem("expenses",index,{amount:event.target.value})} /></label>
              <label>Fondo<SearchSelect value={item.fund} onChange={event => editItem("expenses",index,{fund:event.target.value})}>
                <option value="">Seleccionar</option>{funds.filter(fund => fund.active).map(fund => <option key={fund.id} value={fund.id}>{fund.fund_name}</option>)}
              </SearchSelect></label>
              <label>Observaciones<input value={item.notes} onChange={event => editItem("expenses",index,{notes:event.target.value})} /></label>
              <label className="check-label"><input type="checkbox" checked={item.acquisition} onChange={event => editItem("expenses",index,{acquisition:event.target.checked})} /> Incorporar al costo de adquisición</label>
              {editable && <AppButton type="button" className="secondary" iconKey="action.delete" onClick={() => setDraft({ ...draft, expenses:draft.expenses.filter((_:Row,i:number)=>i!==index) })}>Quitar gasto</AppButton>}
            </div>)}
            {editable && <AppButton type="button" className="secondary" iconKey="action.add" disabled={draft.expenses.length>=100}
              onClick={() => setDraft({ ...draft, expenses: [...draft.expenses, expense()] })}>Agregar gasto</AppButton>}
          </fieldset>

          {editable && projection && <><h3>Afectación de fondos</h3><PurchaseFundImpact rows={projection.funds} />
            {projection.issues.map((issue: Row,index:number) => <p key={index}>{[issue.sku,issue.name,issue.type,issue.reason].filter(Boolean).join(" · ")}</p>)}</>}
        </form>
        {warning && <section role="alert">
          <h3>{warning.status === "invalid" ? "Clasificación o fondos pendientes" : "Fondos insuficientes"}</h3>
          {warning.status==="insufficient" && <p>La recepción de esta compra generará saldos negativos en uno o varios fondos. Revisa los importes antes de continuar.</p>}
          <PurchaseFundImpact rows={warning.projection.funds} />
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
          <p>Total de la recepción {money(warning.projection.total,warning.projection.currency)} · Faltante {money(warning.projection.funds.reduce((sum:number,row:Row)=>sum+Number(row.deficit),0),currency)}</p>
          <div className="actions">
            <AppButton className="secondary" disabled={state.busy} onClick={() => {setWarning(null);setCapitalizing(false);}}>Cancelar</AppButton>
            {warning.can_approve && <AppButton className="secondary" disabled={state.busy} onClick={() => {setCapital({});setCapitalizing(true);}}>Capitalizar fondos</AppButton>}
            {warning.can_approve && <AppButton disabled={state.busy} onClick={() => action(() => receive(selected!,warning.deficits))}>Confirmar recepción con saldo negativo</AppButton>}
          </div>
          {capitalizing && <form className="commercial-fields" onSubmit={event=>{
            event.preventDefault();
            const details = Object.fromEntries(new FormData(event.currentTarget));
            action(async()=>{
              await keyedRequest(company,"capitalize_funds",{...details,lines:warning.projection.funds.filter((row:Row)=>Number(capital[row.id])>0)
                .map((row:Row)=>({fund_key:row.fund_key,currency:row.currency,amount:capital[row.id]}))});
              const fresh = await readPurchase(company,"preview",draft);
              setProjection(fresh);setWarning(null);setCapitalizing(false);
            });
          }}>
            <label>Fecha<input name="date" type="date" required defaultValue={today()} /></label>
            <label>Concepto<input name="description" required defaultValue={`Capital para compra #${selected?.purchase_number}`} /></label>
            {warning.projection.funds.filter((row:Row)=>Number(row.deficit)>0).map((row:Row)=><label key={row.id}>{row.fund_name}
              <input type="number" min="0" step=".01" value={capital[row.id]??""} onChange={event=>setCapital({...capital,[row.id]:event.target.value})} /></label>)}
            <AppButton disabled={state.busy||!Object.values(capital).some(value=>Number(value)>0)}>Confirmar capitalización</AppButton>
          </form>}
        </section>}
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
        <strong className="purchase-capture-tally">{draft.lines.filter((item: Row) => item.material).length} líneas · {money(purchaseTotal(draft), draft.currency)}</strong>
        <AppButton type="button" className="secondary" disabled={state.busy} onClick={() => void discard()}>Cancelar</AppButton>
        {editable && state.canWrite && <>
          <AppButton type="submit" form="purchase-fund-document" className="secondary" disabled={state.busy}>Guardar</AppButton>
          <AppButton type="button" disabled={state.busy || !!warning} onClick={() => {
            if (!(document.getElementById("purchase-fund-document") as HTMLFormElement)?.reportValidity()) return;
            action(async () => { const saved= await save();await receive(saved); });
          }}>Confirmar recepción</AppButton>
        </>}
      </footer>
    </section></div>}
  </>;
}

function purchaseTotal(draft: Row) {
  return draft.lines.reduce((sum:number,item:Row)=>sum+(purchaseLineTotal(item.quantity, item.unit_price, item.discount) ?? 0),0)+draft.expenses.reduce((sum:number,item:Row)=>sum+Number(item.amount||0),0);
}
