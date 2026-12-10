import { adminMoney as unitMoney } from "./admin-presentation";
import "./purchase-capture.css";
import PurchaseAmounts from "./PurchaseAmounts";
import PurchaseCapturedLines from "./PurchaseCapturedLines";
import { purchaseLineTotal } from "./purchase-line-model";
import SupplySuggestions from "./SupplySuggestions";
import { useEffect, useState } from "react";
import { AppButton } from "./AppIcon";
import { confirmAction } from "./ConfirmDialog";
import ResponsiveTable from "./ResponsiveTable";
import SearchSelect from "./SearchSelect";
import PurchasePriceEditor from "./PurchasePriceEditor";
import { PurchaseFundImpact } from "./PurchaseFunds";
import { request } from "./commerce";
import { SearchField } from "./PoolControls";
import { operation, mutate, useOperation, keyedRequest, money, today, type Row } from "./operations";

type DraftLine = {
  key: string;
  id?: string;
  revision?: number;
  material_id: string;
  supplier_id: string;
  unit_id: string;
  quantity: string;
  notes: string;
  presentation_id: string;
  unit_price: string;
  currency: string;
  discount: string;
};
const blankLine = (): DraftLine => ({
  key: crypto.randomUUID(), material_id: "", supplier_id: "", unit_id: "", quantity: "", notes: "", presentation_id:"", unit_price:"", currency:"", discount:"0",
});
const quantity = (value: unknown) => Number(value).toLocaleString("es-GT", { maximumFractionDigits: 8 });

export default function PurchasePlanning({ company, catalog, refresh, currency, onOpenPurchase, onDraftsGenerated, activeTab }: {
  activeTab: number;
  onDraftsGenerated: () => void;
  company: string; catalog: Row; refresh: number; currency: string; onOpenPurchase:(id:string)=>void;
}) {
  const state = useOperation(company, "inventory");
  const [lines, setLines] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("");
  const [filter, setFilter] = useState("pending");
  const [activeLine, setActiveLine] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftLine[] | null>(null);
  const [original, setOriginal] = useState("");
  const [priceRevision,setPriceRevision]=useState(0);
  const [market,setMarket]=useState<Row[]>([]);
  const [extraSuppliers,setExtraSuppliers]=useState<Row[]>([]);
  const [selected,setSelected]=useState<string[]>([]);
  const [projection,setProjection]=useState<Row>();
  const [projectionError,setProjectionError]=useState("");
  const [generated,setGenerated]=useState<Row[]>([]);
  const suppliers=[...new Map<string,Row>([...catalog.suppliers,...extraSuppliers].map(row=>[row.id,row])).values()];
  async function loadMarket() {
    const data=await request("supply_planning",{p_company:company});
    setMarket(data.articles);
    return data.articles as Row[];
  }
  const dirty = draft !== null && JSON.stringify(draft) !== original;

  async function load() {
    const rows = await operation(company, "purchase_plan");
    setLines(rows);
    setLoading(false);
  }
  useEffect(() => { void state.run(async()=>{await Promise.all([load(),loadMarket()]);}); }, [company, refresh]);
  const pending=lines.filter(row=>!row.purchased&&!row.purchase_document_id);
  const included=pending.filter(row=>selected.includes(row.id));
  const ready=included.length>0&&included.every(row=>row.unit_price!=null&&row.supplier_id&&row.currency===currency);
  useEffect(()=>{
    let active=true;
    setProjection(undefined);
    setProjectionError("");
    if(ready) {
      const timer=setTimeout(()=>{
        request("manage_purchase",{p_company:company,p_action:"preview",p_data:{currency,date:today(),lines:included.map(row=>({
          material:row.material_id,presentation:row.presentation_id,unit:row.unit_id,quantity:row.quantity,
          unit_price:row.unit_price,discount:row.discount,
        })),expenses:[]}}).then(data=>{if(active)setProjection(data);}).catch(error=>{if(active)setProjectionError(error.message);});
      },180);
      return()=>{active=false;clearTimeout(timer);};
    }
    return()=>{active=false;};
  },[company,currency,lines,selected,ready]);

  function open(row?: Row) {
    const next: DraftLine[] = row ? [{
      key: row.id, id: row.id, revision: row.revision, material_id: row.material_id,
      supplier_id: row.supplier_id || "", unit_id: row.unit_id,
      quantity: String(row.quantity), notes: row.notes, presentation_id:row.presentation_id??"",
      unit_price:row.unit_price==null?"":String(row.unit_price), currency:row.currency??currency, discount:String(row.discount??0),
    }] : [blankLine()];
    setDraft(next);
    setActiveLine(next[0].key);
    setOriginal(JSON.stringify(next));
    state.setError("");
  }
  async function close() {
    if (state.busy) return;
    if (dirty && !await confirmAction("¿Salir de la orden de compra sin guardar los cambios?")) return;
    setDraft(null);
    state.setError("");
  }
  function change(key: string, patch: Partial<DraftLine>) {
    setDraft(current => current?.map(line => line.key === key ? { ...line, ...patch } : line) ?? null);
  }

  const focusLine = (key: string) => {
    setActiveLine(key);
    requestAnimationFrame(() => document.getElementById("plan-material-" + key)?.focus());
  };
  const visible = lines.filter(line =>
    (!supplierFilter || line.supplier_id === supplierFilter) &&
    (filter === "all" || (filter === "purchased" ? line.purchased||line.purchase_state==="received" : !line.purchased&&!line.purchase_document_id)) &&
    [line.material, line.sku, line.supplier, line.notes].join(" ").toLocaleLowerCase("es-GT").includes(query.toLocaleLowerCase("es-GT")),
  );
  return <><div id="purchase-panel-0" role="tabpanel" aria-labelledby="purchase-tab-0" hidden={activeTab !== 0}><SupplySuggestions company={company} catalog={{...catalog,suppliers}} plannedLines={pending} refresh={refresh+priceRevision} onPlanSaved={async()=>{await Promise.all([load(),loadMarket()]);}}/></div><div id="purchase-panel-1" role="tabpanel" aria-labelledby="purchase-tab-1" hidden={activeTab !== 1}><section className="catalog purchase-plan-list">
    <div className="catalog-head">
      <h2>Lista de compras</h2>
      {state.canWrite && <AppButton disabled={state.busy} onClick={() => open()}>Agregar materiales</AppButton>}
    </div>
    <div className="toolbar">
      <SearchField aria-label="Buscar en la orden de compra" placeholder="Material, SKU, proveedor o notas"
        value={query} onChange={event => setQuery(event.target.value)} />
      <label>Mostrar<SearchSelect value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="pending">Pendientes</option>
        <option value="purchased">Comprados</option>
        <option value="all">Todos</option>
      </SearchSelect></label>
      <label>Proveedor<SearchSelect value={supplierFilter} onChange={event => setSupplierFilter(event.target.value)}>
        <option value="">Todos</option>
        {suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
      </SearchSelect></label>
    </div>
    {state.error && !draft && <p className="error" role="alert">{state.error}</p>}
    {state.notice && <p role="status">{state.notice}</p>}
    {included.length>0&&!ready&&<p role="status">Completa el proveedor y el precio en la moneda de la empresa para generar los borradores.</p>}
    {included.length>0&&<details className="commercial-details"><summary>Resumen por proveedor</summary>
      <ul>{[...new Set(included.map(row=>row.supplier_id))].map(id=>{
        const group=included.filter(row=>row.supplier_id===id);
        const totals=[...new Set(group.map(row=>row.currency??currency))].map(code=>{
          const rows=group.filter(row=>(row.currency??currency)===code);
          return rows.some(row=>row.unit_price==null)?"Pendiente":money(rows.reduce((sum,row)=>
            sum+(purchaseLineTotal(row.quantity,row.unit_price,row.discount) ?? 0),0),code);
        });
        return <li key={id??"pending"}>{group[0].supplier||"Por definir"} · {group.length} · {totals.join(" · ")}</li>;
      })}</ul>
    </details>}
    {ready&&<details className="commercial-details"><summary>Proyección de fondos</summary>
      {projectionError&&<p role="alert">{projectionError}</p>}
      {projection&&<><PurchaseFundImpact rows={projection.funds}/><p>Capital adicional requerido {money(
        projection.funds.reduce((sum:number,row:Row)=>sum+Number(row.deficit),0),currency)}</p>
        {projection.issues.map((issue:Row,index:number)=><p key={index}>{issue.name} · {issue.reason}</p>)}</>}
    </details>}
    {generated.length>0&&<div className="actions">{generated.map(row=><AppButton key={row.id} className="secondary"
      onClick={()=>onOpenPurchase(row.id)}>Abrir compra #{row.number}</AppButton>)}</div>}
    <div className="table-wrap"><ResponsiveTable mobileTable={false} mobileInitiallyExpanded={false} compactRowActions>
      <thead><tr><th>Selección</th><th>Estado</th><th>Material</th><th>Proveedor</th><th>Cantidad</th><th>Unidad</th><th>Precio</th><th>Importe</th><th>Notas</th><th>Acciones</th></tr></thead>
      <tbody>{visible.map(line => <tr key={line.id}>
        <td>{!line.purchase_document_id&&!line.purchased&&<input type="checkbox" aria-label={`Seleccionar ${line.material}`}
          checked={selected.includes(line.id)} onChange={event=>setSelected(current=>event.target.checked?
            [...current,line.id]:current.filter(id=>id!==line.id))}/>}</td>
        <td data-sort-value={line.purchased ? 1 : 0}>{line.purchase_document_id?
          <AppButton className="secondary" onClick={()=>onOpenPurchase(line.purchase_document_id)}>
            {line.purchase_state==="received"?"Recibida":line.purchase_state==="cancelled"?"Cancelada":"Borrador"} #{line.purchase_number}
          </AppButton>:line.purchased?"Marcada como comprada":"En planificación"}</td>
        <td>{line.material}{line.sku && <small>{line.sku}</small>}</td>
        <td>{line.supplier || "Por definir"}</td>
        <td data-sort-value={line.quantity}>{quantity(line.quantity)}</td>
        <td>{line.unit}</td><td data-sort-value={line.unit_price}>{unitMoney(line.unit_price,line.currency??currency,8)}</td>
        <td data-sort-value={line.unit_price==null?"":purchaseLineTotal(line.quantity,line.unit_price,line.discount)}>
          {money(line.unit_price==null?null:purchaseLineTotal(line.quantity,line.unit_price,line.discount),line.currency??currency)}</td><td data-sort-value={line.notes || ""}>{line.notes && <details className="purchase-note">
          <summary aria-label={`Notas de ${line.material}`}>Ver nota</summary><span>{line.notes}</span>
        </details>}</td>
        <td className="actions">{state.canWrite && !line.purchase_document_id && <>
          <AppButton className="secondary" iconKey="action.edit" aria-label="Editar" title="Editar" disabled={state.busy} onClick={() => open(line)}/>
          <AppButton className="secondary danger" iconKey="action.delete" aria-label="Eliminar" title="Eliminar" disabled={state.busy} onClick={() => state.run(async () => {
            if (!await confirmAction(`¿Eliminar ${line.material} de la orden de compra?`)) return;
            await mutate(company, "purchase_plan_delete", { id: line.id, revision: line.revision });
            await load();
          })}/>
        </>}</td>
      </tr>)}</tbody>
    </ResponsiveTable></div>
    {!visible.length && <p className="empty">{loading ? "Consultando orden de compra…" : "No hay materiales para estos filtros."}</p>}
    {included.length > 0 && <div className="purchase-selection-bar">
    <p className="purchase-plan-summary">{included.length} seleccionadas · {new Set(included.map(row=>row.supplier_id).filter(Boolean)).size} proveedores · {ready?
      money(included.reduce((total,row)=>total+(purchaseLineTotal(row.quantity,row.unit_price,row.discount) ?? 0),0),currency)
      :included.length?"Presupuesto incompleto":money(0,currency)}</p>
    {ready&&state.canWrite&&<AppButton disabled={state.busy} onClick={()=>void state.run(async()=>{
      const result=await keyedRequest(company,"generate_planned_purchases",{ids:included.map(row=>row.id).sort()});
      setGenerated(result);setSelected([]);onDraftsGenerated();await load();
    })}>Generar borradores de compra</AppButton>}
    </div>}
    {draft && <div className="overlay commercial-overlay">
      <section className="modal commercial-dialog purchase-capture" role="dialog" aria-modal="true" aria-labelledby="purchase-plan-title"
        data-navigation-dirty={dirty}>
        <header className="commercial-header">
          <h2 id="purchase-plan-title">{draft[0]?.id ? "Editar línea" : "Agregar a la orden de compra"}</h2>
          <AppButton className="secondary" disabled={state.busy} aria-label="Cerrar" onClick={() => void close()}>×</AppButton>
        </header>
        <div className="commercial-body">
        {state.error && <p className="error" role="alert">{state.error}</p>}
        <form id="purchase-plan-form" data-dirty-managed onSubmit={event => {
          event.preventDefault();
          void state.run(async () => {
            await mutate(company, "purchase_plan_save", {
              lines: draft.map(({ key: _key, ...line }) => line),
            });
            setDraft(null);
            state.setNotice("Orden de compra guardada.");
            await load();
          });
        }}>
          {draft.map(line => {
            const material = catalog.materials.find((item: Row) => item.id === line.material_id);
            const baseUnit = catalog.units.find((item: Row) => item.id === material?.unit_id);
            const article=market.find(item=>item.kind==="material"&&item.id===line.material_id);
            const offers:Row[]=article?.offers??[];
            const offer=offers.find(item=>item.id===line.presentation_id);
            const best=offers.filter(item=>item.currency===(line.currency||currency)&&item.unit_cost!=null)
              .sort((a,b)=>Number(a.unit_cost)-Number(b.unit_cost))[0];
            const source=offer?.currency===(line.currency||currency)?offer:undefined;
            return <fieldset key={line.key} hidden={activeLine !== line.key} className="commercial-fields" disabled={state.busy}
                onInvalid={event => { if (activeLine !== line.key) { event.preventDefault(); focusLine(line.key); } }}>
              <div className="purchase-line-grid">
              <label>Material<SearchSelect id={"plan-material-" + line.key} required value={line.material_id} onChange={event => {
                const selected = catalog.materials.find((item: Row) => item.id === event.target.value);
                const next=market.find(item=>item.kind==="material"&&item.id===selected?.id);
                const available=(next?.offers??[]).filter((item:Row)=>item.currency===currency&&item.unit_cost!=null);
                const candidate=next?.last?.supplier_id
                  ?available.find((item:Row)=>item.supplier_id===next.last.supplier_id&&item.id===next.last.presentation_id)
                    ??available.find((item:Row)=>item.supplier_id===next.last.supplier_id)
                  :available.sort((a:Row,b:Row)=>Number(a.unit_cost)-Number(b.unit_cost))[0];
                change(line.key, {material_id:event.target.value,unit_id:candidate?.unit_id??selected?.unit_id??"",
                  supplier_id:candidate?.supplier_id??next?.last?.supplier_id??"", presentation_id:candidate?.id??"",
                  unit_price:candidate?.amount==null?"":String(Number(candidate.amount)/Number(candidate.quantity)),currency,discount:"0"});
              }}>
                <option value="">Seleccionar</option>
                {!material && line.material_id && <option value={line.material_id} disabled>Material inactivo</option>}
                {catalog.materials.map((item: Row) => <option key={item.id} value={item.id}>{item.sku ? item.sku + " · " : ""}{item.name}</option>)}
              </SearchSelect></label>
              <label>Proveedor<SearchSelect value={line.supplier_id} onChange={event => {
                const candidate=offers.find(item=>item.supplier_id===event.target.value&&item.currency===(line.currency||currency)&&item.amount!=null);
                change(line.key,{supplier_id:event.target.value,presentation_id:candidate?.id??"",unit_id:candidate?.unit_id??line.unit_id,
                  unit_price:candidate?.amount==null?"":String(Number(candidate.amount)/Number(candidate.quantity))});
              }}>
                <option value="">Por definir</option>
                {suppliers.map((item: Row) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </SearchSelect></label>
              <label>Presentación<SearchSelect value={line.presentation_id} onChange={event=>{
                const item=offers.find(item=>item.id===event.target.value);
                change(line.key,{presentation_id:event.target.value,unit_id:item?.unit_id??line.unit_id,
                  unit_price:item?.amount==null?"":String(Number(item.amount)/Number(item.quantity)),currency:item?.currency??currency});
              }}><option value="">Sin presentación</option>{offers.filter(item=>item.supplier_id===line.supplier_id).map(item=>
                <option key={item.id} value={item.id}>{item.presentation} · {item.quantity} {item.unit}</option>)}</SearchSelect></label>
              <label>UM<SearchSelect required disabled={!!offer} value={line.unit_id} onChange={event => change(line.key, { unit_id: event.target.value,unit_price:"" })}>
                <option value="">Seleccionar</option>
                {catalog.units.filter((item: Row) => !baseUnit || item.dimension === baseUnit.dimension)
                  .map((item: Row) => <option key={item.id} value={item.id}>{item.name} ({item.symbol})</option>)}
              </SearchSelect></label>
              <PurchaseAmounts quantity={line.quantity} price={line.unit_price} discount={line.discount} currency={line.currency || currency} quantityRequired
                onQuantity={value => change(line.key, { quantity: value })}
                onPrice={value => change(line.key, { unit_price: value })}
                onDiscount={value => change(line.key, { discount: value })} />
              </div>
              {article&&<details className="commercial-details"><summary>Referencias comerciales</summary>
                <p>Última compra {article.last?article.last.supplier+" · "+money(article.last.unit_cost,article.last.currency)+" / "+article.unit:"Sin registro"}</p>
                <p>Precio vigente {source?money(source.unit_cost,source.currency)+" / "+article.unit+" · "+(source.date??"Sin fecha"):"Sin registro"}</p>
                <p>Mejor precio {best?best.supplier+" · "+money(best.unit_cost,best.currency)+" / "+article.unit:"Sin registro"}</p>
                {best&&article.last?.currency===best.currency&&article.last?.unit_cost!=null&&<p>Diferencia frente a última compra {
                  money(Number(best.unit_cost)-Number(article.last.unit_cost),best.currency)
                }{Number(article.last.unit_cost)>0?" · "+((Number(best.unit_cost)/Number(article.last.unit_cost)-1)*100).toFixed(2)+"%":""}</p>}
                <PurchasePriceEditor company={company} article={{...article,base_unit_id:article.unit_id,unit_id:line.unit_id}}
                  supplier={line.supplier_id} offer={offer} currency={line.currency||currency} units={catalog.units}
                  price={line.unit_price===""?"":String(Number(line.unit_price)*Number(offer?.quantity??1))}
                  onSaved={async()=>{await loadMarket();setPriceRevision(value=>value+1);}}
                  onSupplier={async id=>{const next=await operation(company,"inventory");setExtraSuppliers(next.suppliers??[]);
                    change(line.key,{supplier_id:id,presentation_id:"",unit_price:""});setPriceRevision(value=>value+1);}}/>
              </details>}
              <details className="commercial-details"><summary>Notas</summary><label><textarea aria-label="Notas" maxLength={2000} value={line.notes} onChange={event => change(line.key, { notes: event.target.value })} /></label>
              </details>
              <AppButton type="button" className="secondary catalog-icon-button" iconKey="action.collapse" aria-label="Contraer línea" title="Contraer línea" onClick={() => setActiveLine(null)}/>
            </fieldset>;
          })}
          <PurchaseCapturedLines editable={!state.busy} removable={!draft[0]?.id} lines={draft.filter(line => line.material_id).map(line => ({
            key: line.key, material: catalog.materials.find((row: Row) => row.id === line.material_id)?.name ?? "Material inactivo",
            supplier: suppliers.find(row => row.id === line.supplier_id)?.name ?? "", quantity: line.quantity, price: line.unit_price, unit: catalog.units.find((row: Row)=>row.id===line.unit_id)?.symbol, currency: line.currency || currency,
            total: purchaseLineTotal(line.quantity, line.unit_price, line.discount),
          }))} onEdit={key => focusLine(String(key))} onRemove={key => {
            if (draft[0]?.id) { void close(); return; }
            const next = draft.filter(line => line.key !== key);
            if (next.length) { setDraft(next); setActiveLine(null); }
            else { const blank = blankLine(); setDraft([blank]); focusLine(blank.key); }
          }} />
          {!draft[0]?.id && <AppButton type="button" className="secondary purchase-capture-add" disabled={state.busy || draft.length >= 100}
            onClick={() => {
              const empty = draft.find(line => !line.material_id);
              if (empty) { focusLine(empty.key); return; }
              const next = blankLine(); setDraft([...draft,next]); focusLine(next.key);
            }}>Agregar línea</AppButton>}
        </form>
        </div>
        <footer className="commercial-footer">
          <strong className="purchase-capture-tally">{draft.filter(line => line.material_id).length} líneas
            {Array.from(new Set(draft.map(line => line.currency || currency))).map(code => " · " + money(
              draft.filter(line => (line.currency || currency) === code).reduce((sum,line) => sum + (purchaseLineTotal(line.quantity,line.unit_price,line.discount) ?? 0),0),code))}
          </strong>
          <AppButton type="button" className="secondary" disabled={state.busy} onClick={() => void close()}>Cancelar</AppButton>
          <AppButton form="purchase-plan-form" type="submit" disabled={state.busy}>Guardar</AppButton>
        </footer>
      </section>
    </div>}
  </section></div></>;
}
