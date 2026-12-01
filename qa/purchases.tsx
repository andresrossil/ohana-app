import { createRoot } from "react-dom/client";
import PurchaseFunds from "../src/PurchaseFunds";
import PurchasePlanning from "../src/PurchasePlanning";
import { ConfirmHost } from "../src/ConfirmDialog";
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
import MobileViewport from "../src/MobileViewport";

const materials = ["Aceite de coco", "Aceite de oliva", "Avena fina", "Manteca de karité", "Sal marina"].map((name, index) => ({
  id: "fixture-" + index, name, sku: "MP-" + (index + 1), unit_id: "kg",
}));
const suppliers = [{ id: "fixture-supplier", name: "Proveedor de prueba" }];
const units = [{ id: "kg", name: "Kilogramo", symbol: "kg", dimension: "mass", base_factor: 1 }];
const catalog = { materials, suppliers, units, variants: [] };
const lines = materials.map((material, index) => ({
  material: material.id, unit: "kg", presentation: "", quantity: String(index + 2),
  unit_price: String(10 + index), discount: String(index),
}));
const draft = { supplier: suppliers[0].id, date: "2026-12-01", reference: "QA local", currency: "GTQ", exchange_rate: "1", notes: "", lines, expenses: [] };
const documentRow = { id: "fixture-draft", purchase_number: 12, revision: 1, state: "draft", draft, currency: "GTQ",
  supplier_id: suppliers[0].id, supplier_name: suppliers[0].name, received_on: draft.date, reference: draft.reference };

window.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith("https://fixtures.invalid/")) throw new Error("La prueba solo admite datos locales.");
  const endpoint = new URL(url).pathname.split("/").at(-1);
  const body = JSON.parse(String(init?.body || "{}"));
  let data: unknown = [];
  if (endpoint === "company_permission") data = true;
  if (endpoint === "operations" && body.p_action === "inventory") data = catalog;
  if (endpoint === "supply_planning") data = { articles: [], currency: "GTQ" };
  if (endpoint === "manage_purchase") {
    if (body.p_action === "list") data = [documentRow];
    if (body.p_action === "preview") data = { funds: [], issues: [], total: 240, currency: "GTQ" };
    if (body.p_action === "save") {
      documentRow.draft = body.p_data.purchase;
      data = documentRow;
    }
  }
  return new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
};
const planning = new URLSearchParams(location.search).has("planning");
createRoot(document.getElementById("root")!).render(<div className="shell chrome-shell">
  <MobileViewport />
  <main>
    {planning
      ? <PurchasePlanning company="fixture" catalog={catalog} currency="GTQ" refresh={0} onOpenPurchase={() => {}} />
      : <PurchaseFunds company="fixture" canManage catalog={catalog} currency="GTQ" onChanged={async () => {}} />}
    <ConfirmHost />
  </main>
</div>);
