import { ChevronRight } from "lucide-react";
import { fundAmountTone } from "./purchase-fund-model";
import "./commercial-compact.css";
import "./fund-name-editor.css";
import { adminDate } from "./admin-presentation";
import { configurePurchaseFunds, type PurchaseFund } from "./PurchaseFundAssignment";
import { compactMoney as displayMoney } from "./commercial-compact";
import "./supply-planning.css";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AppButton, AppIcon } from "./AppIcon";
import { confirmAction } from "./ConfirmDialog";
import { supabase as db } from "./client";
import { salesWorklist } from "./commerce";
import { operationFinished, operationStarted } from "./navigation-protection";
import { keyedRequest, today, type Row } from "./operations";
import SearchSelect from "./SearchSelect";
import ResponsiveTable from "./ResponsiveTable";
import { openSaleDocument } from "./SaleDocument";

const labels: Record<string, string> = {
  sale: "Distribución por venta", expense: "Gasto manual", transfer: "Transferencia",
  capitalization: "Capitalización", purchase: "Salida por compra", reversal: "Anulación", pending: "Pendiente de costos",
};
const historyFundName = (name: string) => /^servitoallas?$/i.test(name.trim()) ? "Maquinaria" : name;
const pageSize = 50;
const fundId = (fund: Row) => fund.currency + "/" + fund.fund_key;
const balanceClass = (value: number) => "fund-amount-" + (value === 0 ? "zero" : fundAmountTone(value));
const initialFilters = { from: "", to: "", fund: "", kind: "", origin: "", user: "", document: "" };
const capitalOrigins: Record<string,string> = {owners:"Aportación de propietarios",
  reinvested:"Reinversión de utilidades previamente retiradas",opening:"Ajuste de saldo inicial",other:"Otros ingresos"};
const initialEntry = () => ({ origin: "", destination: "", amount: "", date: today(), description: "", reference: "", capitalOrigin: "owners", notes: "", purchase_number:"" });

const blankLine = () => ({ id: crypto.randomUUID(), fund: "", amount: "" });
const amountCents = (value: string) => /^\d{1,12}(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : 0;
const movementKind = (row: Row) => row.kind==="expense" && row.detail?.total_withdrawal
  ? "Retiro de fondos" : row.kind==="transfer" ? (Number(row.amount)>0?"Transferencia recibida":"Transferencia enviada") : labels[row.kind];
const movementAmount = (row: Row) => (Number(row.amount)>0 ? "+" : "") + displayMoney(row.amount, row.currency);

export default function Funds({ company,onPurchase }: { company: string; onPurchase?:(id:string)=>void }) {
  const [balances, setBalances] = useState<Row[]>([]);
  const [history, setHistory] = useState<Row[]>([]);
  const [filters, setFilters] = useState(initialFilters);
  const [applied, setApplied] = useState(initialFilters);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [mode, setMode] = useState<"expense" | "transfer" | "withdraw_all" | "capitalization" | "">("");
  const [entry, setEntry] = useState(initialEntry);
  const [lines, setLines] = useState(() => [blankLine()]);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [managingFunds, setManagingFunds] = useState(false);
  const [purchaseFunds, setPurchaseFunds] = useState<PurchaseFund[]>([]);
  const [newFund, setNewFund] = useState("");
  const [editingFund, setEditingFund] = useState<Row | null>(null);
  const [fundName, setFundName] = useState("");
  const renameTrigger = useRef<HTMLButtonElement | null>(null);
  const nextFundName = fundName.trim();
  const renameDirty = !!editingFund && nextFundName !== editingFund.fund_name.trim();
  const duplicateFundName = !!editingFund && !!nextFundName && balances.some(fund =>
    fundId(fund) !== fundId(editingFund) && fund.fund_name.trim().toLocaleLowerCase("es") === nextFundName.toLocaleLowerCase("es"));
  const displayedFundName = (movement: Row) =>
    balances.find(fund => fundId(fund) === fundId(movement))?.fund_name ?? historyFundName(movement.fund_name);
  const [detail, setDetail] = useState<Row | null>(null);
  const origin = balances.find((fund) => fundId(fund) === entry.origin);
  const currencies = [...new Set(balances.map((fund) => fund.currency))];

  const capitalizing = mode === "capitalization";
  const selections = lines.map(line => ({
    fund: balances.find(fund => fundId(fund) === line.fund),
    cents: amountCents(line.amount),
  }));
  const validCapitalization = !!entry.description.trim() && !!entry.date &&
    selections.every(({ fund, cents }) => fund && cents > 0) &&
    new Set(lines.map(line => line.fund)).size === lines.length;
  const capitalTotals = currencies.map(currency => ({
    currency,
    previous: balances.filter(fund => fund.currency === currency)
      .reduce((sum, fund) => sum + Math.round(Number(fund.balance) * 100), 0),
    contribution: selections.filter(({ fund }) => fund?.currency === currency)
      .reduce((sum, line) => sum + line.cents, 0),
  }));
  const totalLabel = (pick: (total: (typeof capitalTotals)[number]) => number) =>
    capitalTotals.map(total => displayMoney(pick(total) / 100, total.currency)).join(" · ");

  const withdrawingAll = mode === "withdraw_all";
  const withdrawable = balances.filter((fund) => Number(fund.balance) > 0);
  const withdrawalTotals = currencies.map((currency) => ({
    currency,
    amount: withdrawable.filter((fund) => fund.currency === currency)
      .reduce((sum, fund) => sum + Number(fund.balance), 0),
  })).filter(({ amount }) => amount > 0);

  async function load(next = applied, nextPage = page, includeHistory = showHistory && historyLoaded) {
    let query = db.from("fund_movements").select("*").eq("company_id", company);
    if (next.from) query = query.gte("occurred_on", next.from);
    if (next.to) query = query.lte("occurred_on", next.to);
    if (next.kind === "withdrawal") query = query.eq("kind","expense").eq("detail->>total_withdrawal","true");
    else if (next.kind === "incoming") query = query.eq("kind","transfer").gt("amount",0);
    else if (next.kind === "outgoing") query = query.eq("kind","transfer").lt("amount",0);
    else if (next.kind) query = query.eq("kind", next.kind);
    if (next.origin === "automatic") query = query.in("kind",["sale","purchase","reversal","pending"]);
    if (next.origin === "manual") query = query.in("kind",["capitalization","expense","transfer"]);
    if (/^[0-9a-f-]{36}$/i.test(next.user)) query = query.eq("created_by",next.user);
    if (next.fund) {
      const [currency, key] = next.fund.split("/");
      query = query.eq("fund_key", key).eq("currency", currency);
    }
    if (next.document.trim()) {
      const number = next.document.trim().replace(/^#/, "");
      query = /^\d+$/.test(number)
        ? query.or(`document_number.eq.${number},reference.eq.${number}`)
        : query.eq("reference", next.document.trim());
    }
    const [summary, rows] = await Promise.all([
      db.from("fund_balances").select("*").eq("company_id", company).order("fund_name"),
      includeHistory ? query.order("occurred_on", { ascending: false }).order("created_at", { ascending: false })
        .order("id").range(nextPage * pageSize, (nextPage + 1) * pageSize) : null,
    ]);
    if (summary.error) throw summary.error;
    if (rows?.error) throw rows.error;
    setBalances(summary.data);
    if (!rows) return;
    setHistoryLoaded(true);
    setHistory(rows.data.slice(0, pageSize));
    setMore(rows.data.length > pageSize);
    setPage(nextPage);
    setApplied(next);
  }

  async function run(work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try { await work(); }
    catch (failure) { setError((failure as Error).message); }
    finally { locked.current = false; setBusy(false); }
  }

  useEffect(() => { void run(() => load(initialFilters, 0)); }, [company]);

  async function loadPurchaseFunds() {
    const result = await db.from("purchase_funds").select("id,fund_name,currency,active")
      .eq("company_id", company).order("fund_name");
    if (result.error) throw result.error;
    setPurchaseFunds(result.data);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (capitalizing ? !validCapitalization : withdrawingAll ? !withdrawable.length : !origin) return;
    const destination = balances.find((fund) => fundId(fund) === entry.destination);
    if (mode === "transfer" && (!destination || destination.currency !== origin?.currency)) return;
    void run(async () => {
      if (withdrawingAll && !await confirmAction(
        "Se registrará un gasto por el saldo completo de cada fondo con saldo positivo. Total: " +
          withdrawalTotals.map(({ amount, currency }) => displayMoney(amount, currency)).join(" · "),
        { title: "Confirmar retiro total", confirmText: "Registrar retiro total", danger: true },
      )) return;
      operationStarted();
      let saved = false;
      try {
        if (capitalizing) {
          await keyedRequest(company, "capitalize_funds", {
            date: entry.date,
            description: entry.description.trim(),
            capital_origin: entry.capitalOrigin, notes: entry.notes.trim(),
            lines: selections.map(({ fund, cents }) => ({
              fund_key: fund!.fund_key,
              currency: fund!.currency,
              amount: (cents / 100).toFixed(2),
            })),
          });
        } else if (withdrawingAll) {
          try {
            await keyedRequest(company, "withdraw_all_funds", {
              description: entry.description,
              reference: entry.reference,
              balances: Object.fromEntries(withdrawable.map((fund) => [fundId(fund), Number(fund.balance)])),
            });
          } catch (failure) {
            await load().catch(() => {});
            throw failure;
          }
        } else if (origin) {
          await keyedRequest(company, "record_fund_movement", {
            ...entry, origin: origin.fund_key, currency: origin.currency,
            destination: mode === "transfer" ? destination?.fund_key : "",
          });
        }
        saved = true;
        setEntry(initialEntry());
        setMode("");
        setNotice(capitalizing ? "Capitalización registrada." : withdrawingAll ? "Retiro total registrado como gasto." : mode === "transfer" ? "Transferencia registrada." : "Salida registrada.");
        await load();
      } finally {
        operationFinished(saved);
      }
    });
  }

  function finishRename() {
    setEditingFund(null);
    requestAnimationFrame(() => renameTrigger.current?.focus({ preventScroll: true }));
  }
  async function closeRename() {
    if (busy || (renameDirty && !await confirmAction("¿Cerrar la edición del fondo sin guardar?"))) return;
    setError("");
    finishRename();
  }
  function renameFund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingFund || !renameDirty || !nextFundName || duplicateFundName) return;
    void run(async () => {
      const target = fundId(editingFund);
      operationStarted();
      let saved = false;
      try {
        await configurePurchaseFunds(company, { fund_key: editingFund.fund_key, currency: editingFund.currency, rename_fund: nextFundName });
        saved = true;
      } finally {
        operationFinished(saved);
      }
      setBalances(current => current.map(fund => fundId(fund) === target ? { ...fund, fund_name: nextFundName } : fund));
      finishRename();
      setNotice("Nombre del fondo actualizado.");
      if (managingFunds) await loadPurchaseFunds();
      await load();
    });
  }
  const closeEntry=()=>{setEntry(initialEntry());setMode("");};
  const fundAction=(kind:"expense"|"transfer",fund?:Row)=>{
    setEntry({...initialEntry(),origin:fund?fundId(fund):""});setMode(kind);
  };
  const fundHistory=(fund:Row)=>{
    const next={...initialFilters,fund:fundId(fund)};
    setFilters(next);setShowHistory(true);void run(()=>load(next,0,true));
  };
  return <>
    <section className="supply-heading funds-compact-heading">
      <h1><AppIcon name="module.funds" /> Fondos</h1>
      <AppButton className="secondary" iconKey="action.refresh" aria-label="Actualizar" disabled={busy} onClick={()=>run(()=>load())}>×</AppButton>
      <div className="form-wide funds-totals">{capitalTotals.map(({currency,previous}) =>
        <strong key={currency} className={balanceClass(previous)}>{displayMoney(previous / 100,currency)}{currencies.length>1?" · "+currency:""}</strong>)}</div>
      <details className="admin-options">
        <summary aria-label="Opciones de fondos" title="Opciones de fondos">⋮</summary>
        <div className="admin-options-menu" onClick={event=>{
          if ((event.target as HTMLElement).closest("button")) event.currentTarget.closest("details")!.open=false;
        }}>
        <AppButton className="secondary" iconKey="module.settings" disabled={busy || !!mode}
          aria-expanded={managingFunds} onClick={() => {
            setManagingFunds(!managingFunds);
            if (!managingFunds) void run(async () => { await configurePurchaseFunds(company); await loadPurchaseFunds(); });
          }}>Administrar fondos</AppButton>
        <AppButton className="secondary" iconKey={showHistory ? "action.back" : "action.history"}
          disabled={busy || !!mode} aria-expanded={showHistory} onClick={() => {
            setShowHistory(!showHistory);
            if (!showHistory && historyLoaded) void run(() => load(applied, page, true));
          }}>
          {showHistory ? "Volver al resumen" : "Historial"}
        </AppButton>
        <AppButton className="secondary fund-withdraw-all" iconKey="action.back" disabled={busy || !withdrawable.length || !!mode}
          onClick={() => setMode("withdraw_all")}>Retirar todos los fondos</AppButton>
        </div>
      </details>
      <div className="actions">
        <AppButton iconKey="action.add" disabled={busy || !balances.length || !!mode} onClick={() => {
          setEntry(initialEntry()); setLines([blankLine()]); setMode("capitalization");
        }}>Capitalizar fondos</AppButton>
        <AppButton className="secondary" iconKey="action.download" disabled={busy || !balances.length || !!mode} onClick={() => fundAction("expense")}>Registrar salida</AppButton>
        <AppButton className="secondary" iconKey="control.sort" disabled={busy || !balances.some((a) => balances.some((b) => a !== b && a.currency === b.currency)) || !!mode} onClick={() => fundAction("transfer")}>Transferir fondos</AppButton>
      </div>
    </section>
    {error && !editingFund && <p className="error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {managingFunds && <section className="catalog funds-administration">
      <div className="catalog-head"><h2>Administrar fondos</h2></div>
      <form className="actions" onSubmit={event => {
        event.preventDefault();
        const name = newFund.trim();
        if (!name) return;
        void run(async () => {
          await configurePurchaseFunds(company, { create_fund: name });
          setNewFund("");
          await Promise.all([loadPurchaseFunds(), load()]);
        });
      }}>
        <label>Nombre del fondo<input value={newFund} onChange={event => setNewFund(event.target.value)} maxLength={100} required /></label>
        <AppButton type="submit" iconKey="action.add" disabled={busy || !newFund.trim()}>Crear fondo</AppButton>
      </form>
      <ResponsiveTable showAllMobileFields>
        <thead><tr><th>Fondo</th><th>Moneda</th><th>Estado</th></tr></thead>
        <tbody>{purchaseFunds.map(fund => <tr key={fund.id}>
          <td>{fund.fund_name}</td><td>{fund.currency}</td>
          <td data-sort-value={fund.active ? "Activo" : "Inactivo"}>
            <label className="check-label"><input type="checkbox" checked={fund.active} disabled={busy}
              aria-label={"Activar " + fund.fund_name} onChange={event => {
                const active = event.target.checked;
                void run(async () => {
                  await configurePurchaseFunds(company, { fund: fund.id, active });
                  await loadPurchaseFunds();
                });
              }}/>{fund.active ? "Activo" : "Inactivo"}</label>
          </td>
        </tr>)}</tbody>
      </ResponsiveTable>
    </section>}
    {mode && <div className="overlay commercial-overlay"><section className="modal commercial-dialog" role="dialog" aria-modal="true" aria-label="Movimiento de fondos">
      <header className="commercial-header"><h2>{capitalizing ? "Capitalizar fondos" : withdrawingAll ? "Retirar todos los fondos" : mode === "transfer" ? "Transferir entre fondos" : "Registrar salida"}</h2>
      <AppButton className="secondary" iconKey="action.cancel" aria-label="Cerrar" disabled={busy} onClick={closeEntry}>×</AppButton></header>
      <div className="commercial-body">{error&&<p role="alert" className="error">{error}</p>}
      {withdrawingAll && <>
        <ResponsiveTable showAllMobileFields>
          <thead><tr><th>Fondo</th><th>Monto a retirar</th></tr></thead>
          <tbody>{withdrawable.map((fund) => <tr key={fundId(fund)}>
            <td>{fund.fund_name}</td>
            <td data-sort-value={fund.balance}>{displayMoney(fund.balance, fund.currency)} · {fund.currency}</td>
          </tr>)}</tbody>
        </ResponsiveTable>
        <p><strong>Total a retirar</strong> {withdrawalTotals.map(({ amount, currency }) =>
          displayMoney(amount, currency) + " " + currency).join(" · ") || "Sin saldos positivos"}</p>
      </>}
      <form id="fund-movement" className="commercial-fields" onSubmit={save} aria-busy={busy}>
        {!withdrawingAll && !capitalizing && <><label>{mode === "transfer" ? "Fondo de origen" : "Fondo"}
          <select required value={entry.origin} onChange={(e) => setEntry({ ...entry, origin: e.target.value, destination: "" })}>
            <option value="">Seleccionar</option>
            {balances.map((fund) => <option key={fundId(fund)} value={fundId(fund)}>{fund.fund_name} · {fund.currency}</option>)}
          </select>
        </label>
        {mode === "transfer" && <label>Fondo de destino
          <select required value={entry.destination} onChange={(e) => setEntry({ ...entry, destination: e.target.value })}>
            <option value="">Seleccionar</option>
            {balances.filter((fund) => fund.currency === origin?.currency && fundId(fund) !== entry.origin)
              .map((fund) => <option key={fundId(fund)} value={fundId(fund)}>{fund.fund_name}</option>)}
          </select>
        </label>}
        <label>Monto{origin ? " · " + origin.currency : ""}<input required type="number" inputMode="decimal" min="0.01" step="0.01" value={entry.amount} onChange={(e) => setEntry({ ...entry, amount: e.target.value })} /></label>
        <label>Fecha<input required type="date" value={entry.date} onChange={(e) => setEntry({ ...entry, date: e.target.value })} /></label></>}
        <label>Concepto<input required maxLength={500} value={entry.description} onChange={(e) => setEntry({ ...entry, description: e.target.value })} /></label>
        {capitalizing && <>
          <label>Origen del capital<SearchSelect value={entry.capitalOrigin} onChange={e => setEntry({...entry,capitalOrigin:e.target.value})}>
            {Object.entries(capitalOrigins).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </SearchSelect></label>
          <label>Observaciones opcionales<input value={entry.notes} maxLength={1000} onChange={e => setEntry({...entry,notes:e.target.value})} /></label>
          <label>Fecha<input required type="date" value={entry.date} onChange={e => setEntry({ ...entry, date: e.target.value })} /></label>
          <div className="form-wide fund-capital-lines">
            {lines.map((line, index) => <div className="fund-capital-line" key={line.id}>
              <label>Fondo de destino<SearchSelect required value={line.fund} onChange={e => {
                const fund = e.target.value;
                setLines(previous => previous.map(item => item.id === line.id ? { ...item, fund } : item));
              }}>
                <option value="">Seleccionar</option>
                {balances.map(fund => <option key={fundId(fund)} value={fundId(fund)}
                  disabled={lines.some(item => item.id !== line.id && item.fund === fundId(fund))}>{fund.fund_name} · {fund.currency}</option>)}
              </SearchSelect></label>
              <label>Importe<input required type="number" inputMode="decimal" min="0.01" max="999999999999.99" step="0.01"
                value={line.amount} onChange={e => {
                  const amount = e.target.value;
                  setLines(previous => previous.map(item => item.id === line.id ? { ...item, amount } : item));
                }} /></label>
              <AppButton type="button" className="secondary" iconKey="action.delete" aria-label={`Eliminar línea ${index + 1}`}
                disabled={busy || lines.length === 1} onClick={() => setLines(previous => previous.filter(item => item.id !== line.id))} />
            </div>)}
            <AppButton type="button" className="secondary" iconKey="action.add" disabled={busy || lines.length >= Math.min(balances.length, 100)}
              onClick={() => setLines(previous => [...previous, blankLine()])}>Agregar línea</AppButton>
          </div>
          <dl className="form-wide fund-capital-totals">
            <div><dt>Total de capitalización</dt><dd>{totalLabel(total => total.contribution)}</dd></div>
            <div><dt>Saldo total anterior</dt><dd>{totalLabel(total => total.previous)}</dd></div>
            <div><dt>Nuevo saldo total proyectado</dt><dd>{totalLabel(total => total.previous + total.contribution)}</dd></div>
          </dl>
        </>}
        {mode==="expense" && <label>Número de compra vinculada (opcional)<input type="number" min="1" step="1"
          value={entry.purchase_number} onChange={e=>setEntry({...entry,purchase_number:e.target.value})}/></label>}
        {!capitalizing && <label>Referencia opcional<input maxLength={200} value={entry.reference} onChange={(e) => setEntry({ ...entry, reference: e.target.value })} /></label>}
      </form></div>
      <footer className="commercial-footer"><AppButton className="secondary" disabled={busy} onClick={closeEntry}>Cancelar</AppButton>
        <AppButton type="submit" form="fund-movement" disabled={busy||(capitalizing&&!validCapitalization)||(withdrawingAll&&!withdrawable.length)}>{capitalizing?"Confirmar capitalización":withdrawingAll?"Registrar gasto total":"Guardar"}</AppButton>
      </footer>
    </section></div>}
    {!showHistory && <section className="catalog funds-report funds-balance-summary">
      <div className="fund-compact-list">{balances.map(fund=><div className="fund-list-item" key={fundId(fund)}>
        <details>
          <summary><ChevronRight size={16} aria-hidden="true"/><strong>{fund.fund_name}</strong>
            <strong className={balanceClass(Number(fund.balance))}>{displayMoney(fund.balance,fund.currency)}</strong></summary>
          <div className="fund-row-actions">
            <AppButton className="secondary" iconKey="action.download" disabled={busy||!!mode} onClick={()=>fundAction("expense",fund)}>Salida</AppButton>
            <AppButton className="secondary" iconKey="control.sort" disabled={busy||!!mode||!balances.some(b=>b.currency===fund.currency&&fundId(b)!==fundId(fund))} onClick={()=>fundAction("transfer",fund)}>Transferir</AppButton>
            <AppButton className="secondary" iconKey="action.history" disabled={busy||!!mode} onClick={()=>fundHistory(fund)}>Historial</AppButton>
          </div>
        </details>
        <AppButton type="button" className="secondary catalog-icon-button fund-rename-button" iconKey="action.edit"
          aria-label={`Editar fondo ${fund.fund_name}`} disabled={busy || !!mode} onClick={event => {
            renameTrigger.current = event.currentTarget;
            setError("");
            setNotice("");
            setFundName(fund.fund_name);
            setEditingFund(fund);
          }}/>
      </div>)}</div>
      {!balances.length && <p className="muted">Aún no hay fondos con movimientos.</p>}
    </section>}
    {editingFund && <div className="overlay commercial-overlay"><section className="modal commercial-dialog fund-name-dialog"
      role="dialog" aria-modal="true" aria-label="Editar fondo" data-navigation-dirty={renameDirty}
      onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); void closeRename(); } }}>
      <header className="commercial-header"><h2>Editar fondo</h2>
        <AppButton type="button" className="secondary catalog-icon-button" iconKey="action.cancel" aria-label="Cerrar"
          disabled={busy} onClick={() => void closeRename()}/></header>
      <div className="commercial-body">
        <form id="fund-name-form" data-dirty-managed onSubmit={renameFund}>
          <label>Nombre del fondo<input required maxLength={100} autoFocus value={fundName} disabled={busy}
            aria-invalid={duplicateFundName || undefined} onChange={event => {setFundName(event.target.value);setError("");}}/></label>
          {duplicateFundName && <p className="error" role="alert">Ya existe un fondo con ese nombre.</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <p>Saldo actual <strong className={balanceClass(Number(editingFund.balance))}>{displayMoney(editingFund.balance,editingFund.currency)}</strong></p>
        </form>
      </div>
      <footer className="commercial-footer">
        <AppButton type="button" className="secondary" disabled={busy} onClick={() => void closeRename()}>Cancelar</AppButton>
        <AppButton type="submit" form="fund-name-form" iconKey="action.save" disabled={busy || !renameDirty || !nextFundName || duplicateFundName}>Guardar</AppButton>
      </footer>
    </section></div>}
    {showHistory && <section className="catalog funds-report">
      <div className="catalog-head"><h2>Historial de movimientos</h2></div>
      <form className="form-grid" data-dirty-managed onSubmit={(e) => { e.preventDefault(); void run(() => load(filters, 0, true)); }}>
        <label>Desde<input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></label>
        <label>Hasta<input type="date" min={filters.from || undefined} value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></label>
        <label>Fondo<select value={filters.fund} onChange={(e) => setFilters({ ...filters, fund: e.target.value })}>
          <option value="">Todos</option>
          {balances.map((fund) => <option key={fundId(fund)} value={fundId(fund)}>{fund.fund_name} · {fund.currency}</option>)}
        </select></label>
        <label>Tipo<select value={filters.kind} onChange={(e) => setFilters({ ...filters, kind: e.target.value })}>
          <option value="">Todos</option>
          {Object.entries({...labels,withdrawal:"Retiro de fondos",incoming:"Transferencia recibida",outgoing:"Transferencia enviada"}).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
        </select></label>
        <label>Origen<select value={filters.origin} onChange={e=>setFilters({...filters,origin:e.target.value})}>
          <option value="">Todos</option><option value="automatic">Automático</option><option value="manual">Manual</option>
        </select></label>
        <label>ID del usuario<input value={filters.user} onChange={e=>setFilters({...filters,user:e.target.value})} /></label>
        <label>Factura o referencia exacta<input value={filters.document} onChange={(e) => setFilters({ ...filters, document: e.target.value })} /></label>
        <div className="actions"><AppButton type="submit" disabled={busy}>Filtrar</AppButton>
          <AppButton className="secondary" disabled={busy} onClick={() => { setFilters(initialFilters); setHistoryLoaded(false); setHistory([]); setApplied(initialFilters); setPage(0); setMore(false); }}>Limpiar</AppButton></div>
      </form>
      {historyLoaded && <ResponsiveTable>
        <thead><tr>{["Fecha", "Tipo", "Documento", "Cliente", "Producto", "Fondo", "Concepto", "Importe", "Acciones"].map((label) => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{history.map((row) => <tr key={row.id}>
          <td data-sort-value={row.occurred_on}>{adminDate(row.occurred_on)}</td><td>{movementKind(row)}</td>
          <td>{row.document_number != null ? "#" + row.document_number : row.reference || "—"}</td>
          <td>{row.customer_name || "—"}</td><td>{row.product_name || "—"}</td>
          <td>{displayedFundName(row)}</td><td>{row.description}</td>
          <td data-mobile-visible className={Number(row.amount)>0 ? "fund-amount-positive" : Number(row.amount)<0 ? "fund-amount-negative" : undefined}>{row.kind === "pending" ? "Pendiente" : movementAmount(row)}</td>
          <td><AppButton className="secondary" onClick={() => setDetail(row)}>Ver detalle</AppButton></td>
        </tr>)}</tbody>
      </ResponsiveTable>}
      {!history.length && <p className="muted">{historyLoaded ? "No hay movimientos para esta consulta." : "Pulsa Filtrar para cargar el historial."}</p>}
      {historyLoaded && <div className="actions">
        <AppButton className="secondary" disabled={busy || page === 0} onClick={() => run(() => load(applied, page - 1))}>Anterior</AppButton>
        <AppButton className="secondary" disabled={busy || !more} onClick={() => run(() => load(applied, page + 1))}>Siguiente</AppButton>
      </div>}
    </section>}
    {detail && <div className="modal-backdrop"><section className="modal funds-report" role="dialog" aria-modal="true" aria-label="Detalle del movimiento">
      <h2>{movementKind(detail)} · {displayedFundName(detail)}</h2>
      <p>{detail.description} · {adminDate(detail.occurred_on)}</p>
      {detail.kind !== "pending" && <p className={detail.kind === "capitalization" ? "fund-amount-positive" : undefined}>{movementAmount(detail)}</p>}
      {detail.kind === "capitalization" && detail.detail?.capital_origin && <p>{capitalOrigins[detail.detail.capital_origin]}</p>}
      {detail.detail?.notes && <p>{detail.detail.notes}</p>}
      {detail.created_by && <p>Usuario responsable · {detail.created_by}</p>}
      {detail.detail?.supplier && <p>Proveedor · {detail.detail.supplier}</p>}
      {detail.reference && <p>Referencia · {detail.reference}</p>}
      {detail.detail?.reasons?.map((reason: string) => <p key={reason}>{reason}</p>)}
      {detail.detail?.counterpart && <p>{detail.amount < 0 ? "Destino" : "Origen"} · {detail.detail.counterpart}</p>}
      {detail.detail?.costs?.length > 0 && <p>
        Origen de costos · {[...new Set<string>(detail.detail.costs.map((cost: Row) =>
          cost.source?.basis === "current_formula" ? `Fórmula vigente v${cost.source.version}` : "Producción histórica"
        ))].join(", ")}
      </p>}
      <div className="actions">
        {detail.purchase_document_id && onPurchase && <AppButton className="secondary" onClick={()=>onPurchase(detail.purchase_document_id)}>Ver compra</AppButton>}
        {detail.order_id && <AppButton className="secondary" onClick={() => {
          if (!openSaleDocument(() => salesWorklist(company, "detail", { order: detail.order_id }), "invoice")) {
            setError("Permite las ventanas emergentes para abrir la factura.");
          }
        }}>Ver factura</AppButton>}
        <AppButton className="secondary" onClick={() => setDetail(null)}>Cerrar</AppButton>
      </div>
    </section></div>}
  </>;
}
