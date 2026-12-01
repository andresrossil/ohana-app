import "./purchase-fund-assignment.css";
import { useEffect, useRef, useState } from "react";
import { AppButton } from "./AppIcon";
import { supabase } from "./client";
import { confirmAction } from "./ConfirmDialog";
import { keyedRequest } from "./operations";
import ResponsiveTable from "./ResponsiveTable";
import SearchSelect from "./SearchSelect";

type Classification = { id: string; name: string; revision: number; purchase_fund_id: string | null };
export type PurchaseFund = { id: string; fund_name: string; currency: string; active: boolean };

export const configurePurchaseFunds = (company: string, data: Record<string, unknown> = {}) =>
  keyedRequest(company, "manage_purchase", data, "configure");

export default function PurchaseFundAssignment({ company, onClose, onSaved }: {
  company: string; onClose: () => void; onSaved: () => void;
}) {
  const [records, setRecords] = useState<{ types: Classification[]; funds: PurchaseFund[]; currency: string }>();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    heading.current?.focus();
    async function load() {
      // Register existing ledger funds as eligible choices without posting movements.
      await configurePurchaseFunds(company);
      const [types, funds, organization] = await Promise.all([
        supabase.from("material_types").select("id,name,revision,purchase_fund_id").eq("company_id", company).order("name"),
        supabase.from("purchase_funds").select("id,fund_name,currency,active").eq("company_id", company).order("fund_name"),
        supabase.from("companies").select("currency").eq("id", company).single(),
      ]);
      if (types.error) throw types.error;
      if (funds.error) throw funds.error;
      if (organization.error) throw organization.error;
      if (active) setRecords({ types: types.data, funds: funds.data, currency: organization.data.currency });
    }
    void load().catch((failure: Error) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [company]);

  const selectedFund = (type: Classification) => draft[type.id] ?? type.purchase_fund_id ?? "";
  const eligible = new Set(records?.funds.filter(fund => fund.active && fund.currency === records.currency).map(fund => fund.id));
  const changes = records?.types.filter(type => selectedFund(type) !== (type.purchase_fund_id ?? "")) ?? [];
  const configured = records?.types.filter(type => eligible.has(selectedFund(type))).length ?? 0;
  async function close() {
    if (writing.current) return;
    if (changes.length && !await confirmAction("¿Salir de Asignación de fondos sin guardar los cambios?")) return;
    onClose();
  }
  async function save() {
    if (!changes.length || writing.current) return;
    writing.current = true;
    setBusy(true);
    setError("");
    try {
      const { error } = await supabase.rpc("save_purchase_fund_assignments", {
        p_company: company,
        p_changes: changes.map(type => ({ type_id: type.id, fund_id: selectedFund(type) || null, revision: type.revision })),
      });
      if (error) throw error;
      onSaved();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  return <div className="overlay commercial-overlay">
    <section className="modal commercial-dialog purchase-fund-assignment" role="dialog" aria-modal="true"
      aria-labelledby="fund-assignment-title" data-navigation-dirty={changes.length > 0}
      onKeyDown={event => { if (event.key === "Escape" && !event.defaultPrevented) { event.stopPropagation(); void close(); } }}>
      <header className="commercial-header">
        <h2 ref={heading} tabIndex={-1} id="fund-assignment-title">Asignación de fondos</h2>
        <AppButton type="button" className="secondary" disabled={busy} aria-label="Cerrar" onClick={() => void close()}>×</AppButton>
      </header>
      <div className="commercial-body">
        {error && <p className="error" role="alert">{error}</p>}
        {!records && !error && <p role="status">Cargando clasificaciones y fondos…</p>}
        {records && (records.types.length ? <ResponsiveTable mobileTable={false} showAllMobileFields>
          <thead><tr><th>Clasificación del material</th><th>Fondo asociado</th><th>Estado</th></tr></thead>
          <tbody>{records.types.map(type => {
            const choice = selectedFund(type);
            const associated = eligible.has(choice);
            return <tr key={type.id}>
              <td>{type.name}</td>
              <td data-sort-value={records.funds.find(fund => fund.id === choice)?.fund_name ?? ""}>
                <SearchSelect aria-label={"Fondo de " + type.name} disabled={busy} value={choice}
                  onChange={event => {
                    const value = event.target.value;
                    setDraft(previous => ({ ...previous, [type.id]: value }));
                  }}>
                  <option value="">Sin fondo asociado</option>
                  {records.funds.filter(fund => eligible.has(fund.id) || fund.id === choice).map(fund =>
                    <option key={fund.id} value={fund.id} disabled={!eligible.has(fund.id)}>
                      {fund.fund_name}{!fund.active ? " · Inactivo" : fund.currency !== records.currency ? " · " + fund.currency : ""}
                    </option>)}
                </SearchSelect>
              </td>
              <td><span className="fund-assignment-status" data-fund-tone={associated ? "positive" : "warning"}>
                {associated ? "Asociado" : "Sin fondo asociado"}
              </span></td>
            </tr>;
          })}</tbody>
        </ResponsiveTable> : <p>No hay clasificaciones registradas para esta empresa.</p>)}
      </div>
      <footer className="commercial-footer">
        {records && <strong className="fund-assignment-count" aria-live="polite">{configured} de {records.types.length} configuradas</strong>}
        <AppButton type="button" className="secondary" disabled={busy} onClick={() => void close()}>Cancelar</AppButton>
        <AppButton type="button" iconKey="action.save" disabled={busy || !changes.length} onClick={() => void save()}>Guardar configuración</AppButton>
      </footer>
    </section>
  </div>;
}
