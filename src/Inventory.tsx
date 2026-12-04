import PurchaseFundAssignment from "./PurchaseFundAssignment";
import InventoryWallToWall from "./InventoryWallToWall";
import PurchaseFunds from "./PurchaseFunds";
import PurchasePlanning from "./PurchasePlanning";
import InventoryAdjustment from "./InventoryAdjustment";
import { CuringProductionTable, summarizeCuringProducts, useCuringProduction } from "./CuringProduction";
import InventoryStock from "./InventoryStock";
import { supabase } from "./client";
import "./inventory-stock.css";
import "./purchase-workspace.css";
import ResponsiveTable from "./ResponsiveTable";
import { AppButton, AppIcon } from "./AppIcon";
import { useEffect, useState } from "react";
import {
  operation,
  useOperation,
  money,
  type Row,
} from "./operations";
const purchaseTabs = ["Compra sugerida", "Lista de compras", "Recepciones"];

export default function Inventory({
  company,
  purchases = false,
  currency = "GTQ",
  productionRead = false,
  canManage = false,
  initialPurchase,onPurchaseOpened,
}: {
  company: string;
  purchases?: boolean;
  currency?: string;
  productionRead?: boolean;
  canManage?: boolean;
  initialPurchase?:string; onPurchaseOpened?:()=>void;
}) {
  const [fundAssignment, setFundAssignment] = useState(false);
  const [plannedPurchase,setPlannedPurchase]=useState<string>();
  const [minimums,setMinimums]=useState<{materials:Row[];products:Row[]}>({materials:[],products:[]});
  const [viewReceipt, setViewReceipt] = useState<Row | null>(null);

  const [purchaseTab, setPurchaseTab] = useState(initialPurchase ? 2 : 0);
  useEffect(() => { if (initialPurchase) setPurchaseTab(2); }, [initialPurchase]);
  const [showCuring, setShowCuring] = useState(false);
  const [curingRevision, setCuringRevision] = useState(0);
  const curing = useCuringProduction(!purchases && productionRead ? company : null, curingRevision);
  const state = useOperation(company, "inventory"),
    [data, setData] = useState<Row>({
      balances: [],
      materials: [],
      variants: [],
      units: [],
      suppliers: [],
      movements: [],
    }),
    [receipts, setReceipts] = useState<Row[]>([]),
    [form, setForm] = useState<"receive" | "adjust" | "count" | "wall-to-wall" | null>(null),
    [query, setQuery] = useState("");
  async function load() {
    const [d, r] = await Promise.all([
      operation(company, "inventory"),
      purchases ? operation(company, "purchase_documents") : Promise.resolve([]),
    ]);
    setData(d);
    setReceipts(r);
  }
  useEffect(() => {
    state.run(load);
  }, [company, purchases]);
  useEffect(()=>{
    if(purchases)return;
    let current=true;
    void Promise.all([
      supabase.from("raw_materials").select("id,minimum_stock").eq("company_id",company).not("minimum_stock","is",null),
      supabase.from("products").select("id,minimum_stock").eq("company_id",company).gt("minimum_stock",0),
    ]).then(([materials,products])=>{if(current)setMinimums({materials:materials.data??[],products:products.data??[]});});
    return ()=>{current=false;};
  },[company,purchases,data]);
  const curingBalances = data.balances.filter(
    (row: Row) => row.item_kind === "variant" && Number(row.blocked) > 0,
  );
  const curingProducts = summarizeCuringProducts(curing.error ? [] : curing.batches ?? []);
  const refresh=()=>{setCuringRevision(revision=>revision+1);void state.run(load);};
  return (
    <>
      {!purchases?<section className="inventory-landing">
        <div className="inventory-heading">
          <h1>Inventario</h1>
          <details className="inventory-help"><summary aria-label="Cómo se calcula lo disponible" title="Cómo se calcula lo disponible"><AppIcon name="status.info"/></summary><p>Disponible = físico − curación registrada − reservado. Los movimientos conservan su origen y costo.</p></details>
          <AppButton className="secondary" iconKey="action.refresh" aria-label="Actualizar" title="Actualizar" disabled={state.busy} onClick={refresh}>×</AppButton>
        </div>
        <div className="inventory-primary">
          {state.canWrite&&<>
            <AppButton onClick={()=>{state.setError("");setForm("receive");}}>Recibir compra</AppButton>
            <AppButton className="secondary" onClick={()=>setForm("adjust")}>Ajustar existencias</AppButton>
            <AppButton className="secondary" onClick={()=>setForm("count")}>Conteo de inventario</AppButton>
          </>}
          <AppButton className="secondary" onClick={()=>setForm("wall-to-wall")}>Levantamientos</AppButton>
        </div>
        <AppButton className="secondary inventory-open-curing" iconKey="status.pending" onClick={()=>setShowCuring(true)}>Productos en curación</AppButton>
      </section>:<header className="purchase-sticky-heading">
        <div className="purchase-heading">
        <h1>Compras</h1>
        <div className="actions">
          {canManage && state.canWrite && <AppButton className="secondary" iconKey="module.settings"
            onClick={() => setFundAssignment(true)}>Configurar fondos</AppButton>}
          <AppButton className="secondary" iconKey="action.refresh" aria-label="Actualizar" title="Actualizar"
            disabled={state.busy} onClick={refresh}/>
        </div>
        </div>
        <div className="dashboard-tabs purchase-tabs" role="tablist" aria-label="Secciones de Compras">
          {purchaseTabs.map((label, index) => <button key={label} type="button" role="tab"
            id={`purchase-tab-${index}`} aria-controls={`purchase-panel-${index}`}
            aria-selected={purchaseTab === index} tabIndex={purchaseTab === index ? 0 : -1}
            onClick={() => setPurchaseTab(index)} onKeyDown={event => {
              const next = { ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2 }[event.key];
              if (next == null) return;
              event.preventDefault();
              setPurchaseTab(next);
              document.getElementById(`purchase-tab-${next}`)?.focus();
            }}>{label}</button>)}
        </div>
      </header>}
      {state.error && !form && (
        <p className="error" role="alert">
          <AppIcon name="status.error" />
          {state.error}
        </p>
      )}
      {state.notice && <p role="status">{state.notice}</p>}
      {showCuring && (
        <div className="overlay">
          <section className="modal operations-dialog" role="dialog" aria-modal="true" aria-labelledby="curing-title">
            <header>
              <h2 id="curing-title">Productos en curación</h2>
              <AppButton className="secondary" onClick={() => setShowCuring(false)}>Cerrar</AppButton>
            </header>
            {productionRead ? (
              <CuringProductionTable state={curing} />
            ) : state.busy ? (
              <p className="empty" role="status">Consultando existencias…</p>
            ) : state.error ? (
              <p className="error" role="alert">No se pudieron consultar las existencias.</p>
            ) : curingBalances.length ? (
              <div className="table-wrap">
                <ResponsiveTable>
                  <thead><tr><th>Producto / variante</th><th>Unidades en curación</th></tr></thead>
                  <tbody>
                    {curingBalances.map((row: Row) => (
                      <tr key={row.item_id}><td>{row.name}</td><td>{Number(row.blocked)}</td></tr>
                    ))}
                  </tbody>
                </ResponsiveTable>
              </div>
            ) : (
              <p className="empty">No hay existencias en curación.</p>
            )}
          </section>
        </div>
      )}
      {form==="wall-to-wall"&&<InventoryWallToWall key={company} company={company}
        onClose={()=>setForm(null)} onPosted={load}/>}
      {(form === "adjust" || form === "count") && (
        <InventoryAdjustment
          key={company+form}
          company={company}
          currency={currency}
          countMode={form==="count"}
          onClose={() => setForm(null)}
          onSaved={async()=>{await load();if(form==="count")state.setNotice("Conteo registrado. Se ajustaron únicamente las diferencias de los artículos capturados.");}}
        />
      )}
      {form === "receive" && (
        <PurchaseFunds key={company} company={company} catalog={data} currency={currency} canManage={canManage}
          create onChanged={load} onClose={() => setForm(null)} />
      )}
      {purchases && viewReceipt && (
        <div className="overlay">
          <section className="modal operations-dialog" role="dialog" aria-modal="true" aria-labelledby="purchase-detail-title">
            <header className="hierarchy-toolbar">
              <h2 id="purchase-detail-title">Compra recibida{viewReceipt.reference ? ` · ${viewReceipt.reference}` : ""}</h2>
              <AppButton className="secondary" onClick={() => setViewReceipt(null)}>Cerrar</AppButton>
            </header>
            <p>{viewReceipt.received_on} · {data.suppliers.find((s: Row) => s.id === viewReceipt.supplier_id)?.name || viewReceipt.supplier_name || "Sin proveedor"}</p>
            <div className="table-wrap"><ResponsiveTable>
              <thead><tr><th>Material</th><th>Cantidad recibida</th><th>Importe</th><th>Estado</th></tr></thead>
              <tbody>{viewReceipt.lines.map((line: Row) => <tr key={line.id}>
                <td>{line.material_name}</td>
                <td>{line.quantity} {data.units.find((u: Row) => u.id === line.unit_id)?.symbol}</td>
                <td>{money(line.amount, line.currency)}</td>
                <td>{line.cancelled_at ? "Cancelada" : "Confirmada"}</td>
              </tr>)}</tbody>
            </ResponsiveTable></div>
            <p><strong>Total registrado {money(viewReceipt.total, viewReceipt.currency)}</strong></p>
          </section>
        </div>
      )}
      {purchases && fundAssignment && <PurchaseFundAssignment key={company} company={company}
        onClose={() => setFundAssignment(false)} onSaved={refresh} />}
      {purchases ? <>
        <PurchasePlanning key={company} company={company} catalog={data} refresh={curingRevision} currency={currency}
          activeTab={purchaseTab} onDraftsGenerated={()=>setCuringRevision(value=>value+1)} onOpenPurchase={id=>{setPlannedPurchase(id);setPurchaseTab(2);}} />
        <div id="purchase-panel-2" role="tabpanel" aria-labelledby="purchase-tab-2" hidden={purchaseTab !== 2}>
          <PurchaseFunds company={company} catalog={data} currency={currency} canManage={canManage}
            historical={receipts} onViewHistorical={setViewReceipt} onChanged={async()=>{await load();setCuringRevision(value=>value+1);}}
            catalogVersion={curingRevision} initialId={purchaseTab===2?(plannedPurchase??initialPurchase):undefined}
            onInitialOpen={()=>{setPlannedPurchase(undefined);onPurchaseOpened?.();}} />
        </div>
      </> : <InventoryStock balances={data.balances} variants={data.variants} minimums={minimums}
        curingProducts={curingProducts} productionRead={productionRead} curingError={curing.error}
        query={query} onQuery={setQuery} />}
    </>
  );
}
