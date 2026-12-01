import { createRoot } from "react-dom/client";
import DashboardReport from "../src/DashboardReport";
import ResponsiveTable from "../src/ResponsiveTable";
import { PurchaseFundImpact } from "../src/PurchaseFunds";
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

const funds = Array.from({ length: 45 }, (_, i) => ({
  id: "fondo-" + i, fund_name: "Fondo " + String(45 - i).padStart(2, "0"),
  currency: "GTQ", balance: 350 + i * 20, amount: i * 12, projected: 350 + i * 8, deficit: 0,
}));
const labels = ["Material", "SKU", "Estado", "Clasificación", "Origen", "Unidad", "Costo actual", "Proveedor"];
function LongList() {
  return <div className="table-wrap"><ResponsiveTable>
    <thead><tr>{labels.map(label => <th key={label}>{label}</th>)}</tr></thead>
    <tbody>{funds.map((fund, i) => <tr key={fund.id}>
      <td>Material {i + 1}</td><td>M{i + 1200}</td><td>Activo</td><td>Materia prima</td>
      <td>Comprado</td><td>Unidad</td><td data-sort-value={fund.amount}>Q {fund.amount}</td><td>Proveedor local</td>
    </tr>)}</tbody>
  </ResponsiveTable></div>;
}
createRoot(document.getElementById("root")!).render(<div className="shell chrome-shell">
  <header className="app-topbar" style={{ padding: "0 14px" }}><strong>Ohana · Validación local</strong></header>
  <main>
    <div className="ohana-home">
      <div className="dashboard-tabs"><button type="button">Compras y fondos</button></div>
      <div className="dashboard-purchase-funds">
        <DashboardReport id="fund-projection" title="Proyección por fondo" icon="module.funds" open toggle={() => {}}>
          <PurchaseFundImpact rows={funds}/>
        </DashboardReport>
        <DashboardReport id="next-report" title="Compras pendientes de recepción" icon="module.purchases" open toggle={() => {}}>
          <LongList/>
        </DashboardReport>
      </div>
    </div>
    <section className="catalog" id="long-list"><h2>Listado administrativo</h2><LongList/></section>
  </main>
</div>);
