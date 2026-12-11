import { useEffect, useState } from "react";
import SearchSelect from "./SearchSelect";
import CatalogBadge from "./CatalogBadge";
import { AppButton, AppIcon } from "./AppIcon";
import { request } from "./commerce";
import type { Row } from "./operations";

export default function CountryCurrencySettings({ onDirty }: { onDirty: (dirty: boolean) => void }) {
  const [data, setData] = useState<Row>({ countries: [], currencies: [] });
  const [country, setCountry] = useState<Row>({ active: true });
  const [currency, setCurrency] = useState<Row>({ active: true });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const updateDirty = (value: boolean) => onDirty(value);
  async function load() {
    const result = await request("platform_admin", { p_action: "list" });
    setData(result);
  }
  useEffect(() => {
    let live = true;
    request("platform_access", {}).then((allowed) => {
      if (!live) return;
      if (!allowed) { setError("No tienes acceso para administrar estos catálogos."); return; }
      void load().catch((e) => setError(e.message));
    }).catch((e) => { if (live) setError(e.message); });
    return () => { live = false; onDirty(false); };
  }, []);
  async function save(action: "country" | "currency", draft: Row) {
    setBusy(true); setError("");
    try {
      await request("platform_admin", { p_action: action, p_data: draft });
      await load();
      if (action === "country") setCountry({ active: true }); else setCurrency({ active: true });
      updateDirty(false);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }
  function editor(action: "country" | "currency", draft: Row, setDraft: (row: Row) => void) {
    const isCountry = action === "country";
    return <form className="catalog-form country-currency-form" onSubmit={(e) => { e.preventDefault(); void save(action, draft); }}>
      <label>Código
        <input required value={draft.code || ""} maxLength={isCountry ? 2 : 3} pattern={isCountry ? "[A-Za-z]{2}" : "[A-Za-z]{3}"} disabled={!!draft.code} onChange={(e) => { setDraft({ ...draft, code: e.target.value.toUpperCase() }); updateDirty(true); }} />
      </label>
      <label>Nombre
        <input required maxLength={100} value={draft.name || ""} onChange={(e) => { setDraft({ ...draft, name: e.target.value }); updateDirty(true); }} />
      </label>
      {isCountry ? <label>Moneda predeterminada
        <SearchSelect required value={draft.default_currency_code || ""} onChange={(e) => { setDraft({ ...draft, default_currency_code: e.target.value }); updateDirty(true); }}>
          <option value="">Seleccionar moneda</option>
          {data.currencies.filter((row: Row) => row.active || row.code === draft.default_currency_code).map((row: Row) => <option key={row.code} value={row.code}>{row.code} · {row.name}</option>)}
        </SearchSelect>
      </label> : <label>Símbolo
        <input required maxLength={12} value={draft.symbol || ""} onChange={(e) => { setDraft({ ...draft, symbol: e.target.value }); updateDirty(true); }} />
      </label>}
      <label>Estado
        <SearchSelect value={String(draft.active !== false)} onChange={(e) => { setDraft({ ...draft, active: e.target.value === "true" }); updateDirty(true); }}>
          <option value="true">Activo</option><option value="false">Inactivo</option>
        </SearchSelect>
      </label>
      <div className="form-actions"><AppButton type="button" className="secondary" disabled={busy || !draft.code} onClick={() => { setDraft({ active: true }); updateDirty(false); }}>Nuevo</AppButton><AppButton disabled={busy}>{busy ? "Guardando…" : "Guardar"}</AppButton></div>
    </form>;
  }
  return <section className="settings-block country-currency-settings">
    <h2>Países y monedas</h2>
    <p>Catálogos globales usados en las fichas de clientes y proveedores. Los cambios no modifican la moneda base de las empresas ni documentos existentes.</p>
    {error && <p role="alert" className="error"><AppIcon name="status.error" />{error}</p>}
    <div className="country-currency-grid">
      <section className="catalog">
        <h3>Países</h3>
        <div className="table-wrap"><table><thead><tr><th>Código</th><th>País</th><th>Moneda predeterminada</th><th>Estado</th><th></th></tr></thead>
          <tbody>{data.countries.map((row: Row) => <tr key={row.code}><td>{row.code}</td><td>{row.name}</td><td>{row.default_currency_code}</td><td><CatalogBadge active={row.active} label={row.active ? "Activo" : "Inactivo"} /></td><td><AppButton className="secondary" onClick={() => { setCountry({ ...row }); updateDirty(false); }}>Editar</AppButton></td></tr>)}</tbody>
        </table></div>
        {editor("country", country, setCountry)}
      </section>
      <section className="catalog">
        <h3>Monedas</h3>
        <div className="table-wrap"><table><thead><tr><th>Código</th><th>Moneda</th><th>Símbolo</th><th>Estado</th><th></th></tr></thead>
          <tbody>{data.currencies.map((row: Row) => <tr key={row.code}><td>{row.code}</td><td>{row.name}</td><td>{row.symbol}</td><td><CatalogBadge active={row.active} label={row.active ? "Activo" : "Inactivo"} /></td><td><AppButton className="secondary" onClick={() => { setCurrency({ ...row }); updateDirty(false); }}>Editar</AppButton></td></tr>)}</tbody>
        </table></div>
        {editor("currency", currency, setCurrency)}
      </section>
    </div>
  </section>;
}
