import { useState } from "react";
import { createRoot } from "react-dom/client";
import PurchaseFundDashboard from "../src/PurchaseFundDashboard";
import Inventory from "../src/Inventory";
import Funds from "../src/Funds";
import { ConfirmHost } from "../src/ConfirmDialog";
import MobileViewport from "../src/MobileViewport";
import "../src/supply-planning.css";
import "../src/style.css";
import "../src/consolidated.css";
import "../src/admin.css";
import "../src/admin-forms.css";
import "../src/configuration.css";
import "../src/mobile.css";
import "../src/layout-polish.css";
import "../src/app-chrome.css";
import "../src/materials-catalog.css";
import "../src/compact-form.css";
import "../src/products-catalog.css";
import "../src/admin-compact.css";
import "../src/dashboard.css";

const types = [
  { id: "raw", name: "Materia prima", revision: 0, purchase_fund_id: "raw-fund" },
  { id: "packing", name: "Material de empaque", revision: 1, purchase_fund_id: null },
  { id: "supplies", name: "Insumos", revision: 1, purchase_fund_id: "reserve" },
];
const funds = [
  { id: "raw-fund", fund_name: "Compras generales", fund_key: "raw-fund", active: true, currency: "GTQ" },
  { id: "packing-fund", fund_name: "Empaque", fund_key: "packing-fund", active: true, currency: "GTQ" },
  { id: "reserve", fund_name: "Reserva", fund_key: "reserve", active: true, currency: "GTQ" },
];
const otherTypes = [{ id: "other", name: "Suministros externos", revision: 0, purchase_fund_id: "other-fund" }];
const otherFunds = [{ id: "other-fund", fund_name: "Fondo externo", fund_key: "other-fund", active: true, currency: "GTQ" }];
const catalog = { materials: [], suppliers: [], units: [], variants: [], balances: [], movements: [] };
window.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname !== "fixtures.invalid") throw new Error("La prueba solo admite datos locales.");
  const body = JSON.parse(String(init?.body ?? "{}"));
  const company = body.p_company ?? url.searchParams.get("company_id")?.slice(3);
  const selectedTypes = company === "other" ? otherTypes : types;
  const selectedFunds = company === "other" ? otherFunds : funds;
  const pending = types[1].purchase_fund_id == null;
  const amount = pending ? 0 : 1066;
  const balances = company === "other" ? [0] : [200, 0, 85];
  const rows = selectedFunds.map((fund, index) => ({
    ...fund, balance: balances[index], amount: index === 1 ? amount : 0,
    projected: balances[index] - (index === 1 ? amount : 0), deficit: index === 1 ? amount : 0,
  }));
  const endpoint = url.pathname.split("/").at(-1);
  let data: unknown = [];
  if (endpoint === "company_permission") data = true;
  if (endpoint === "material_types") data = selectedTypes;
  if (endpoint === "purchase_funds") data = selectedFunds;
  if (endpoint === "companies") data = { currency: "GTQ" };
  if (endpoint === "fund_balances") data = rows;
  if (endpoint === "operations" && body.p_action === "inventory") data = catalog;
  if (endpoint === "manage_purchase" && body.p_action === "configuration") data = selectedFunds;
  if (endpoint === "save_purchase_fund_assignments") {
    for (const patch of body.p_changes) {
      const type = selectedTypes.find(type => type.id === patch.type_id);
      if (type) Object.assign(type, { purchase_fund_id: patch.fund_id, revision: type.revision + 1 });
    }
    data = null;
  }
  if (endpoint === "purchase_fund_report") data = {
    currency: "GTQ", funds: rows, drafts: [], periods: [], classifications: [],
    pending_total: company === "other" ? 0 : 1066,
    invalid_count: pending ? 1 : 0, planning_count: 2, planning_unresolved: pending ? 1 : 0,
    unassigned_purchases: pending ? 1 : 0, unassigned: pending ? 1066 : 0,
    alerts: { unclassified: 0, missing_fund: pending ? 4 : 0, inactive_fund: 0, types_pending: pending ? 1 : 0 },
  };
  return new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
};
function Fixture() {
  const [company, setCompany] = useState("fixture");
  const [view, setView] = useState("dashboard");
  return <div className="shell chrome-shell"><MobileViewport /><main>
    <div className="actions" aria-label="Entorno local" style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
      <button onClick={() => setView("dashboard")}>Panel de prueba</button>
      <button onClick={() => setView("purchases")}>Compras de prueba</button>
      <button onClick={() => setView("funds")}>Fondos de prueba</button>
      <button onClick={() => setCompany(value => value === "fixture" ? "other" : "fixture")}>Cambiar empresa de prueba</button>
    </div>
    {view === "dashboard" && <PurchaseFundDashboard company={company} onPurchases={() => setView("purchases")}
      onFunds={() => setView("funds")} onMaterials={() => {}} />}
    {view === "purchases" && <Inventory key={company} company={company} purchases canManage />}
    {view === "funds" && <Funds key={company} company={company} />}
    <ConfirmHost />
  </main></div>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
