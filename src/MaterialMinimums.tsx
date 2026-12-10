import { useState, type ReactNode } from "react";
import { supabase as db } from "./client";
import { AppButton, AppIcon } from "./AppIcon";
import { AdminClose } from "./AdminLayout";
import ResponsiveTable from "./ResponsiveTable";
import SearchSelect from "./SearchSelect";
import { useOperation, type Row } from "./operations";

type Choices = Record<string, { minimum?: string; maximum?: string }>;

export default function MaterialMinimums({company,onSaved,renderTrigger}:{company:string;onSaved:()=>Promise<void>;renderTrigger:(trigger:ReactNode)=>ReactNode}) {
 const state=useOperation(company,"catalog");
 const [plan,setPlan]=useState<Row|null>(null),[choices,setChoices]=useState<Choices>({}),[result,setResult]=useState<Row|null>(null);
 const num=(n:any)=>n==null||n===""?"-":Number(n).toLocaleString("es-GT",{maximumFractionDigits:8});
 const differences=(plan?.rows||[]).filter((r:Row)=>!r.error&&r.uses>0&&(
  (Number(r.current_minimum||0)!==Number(r.suggested_minimum)||Number(r.current_maximum||0)!==Number(r.suggested_maximum))
  ||r.current_minimum==null||r.current_maximum==null
 ));
 const changingMaterials=new Set(differences.filter((r:Row)=>
  r.current_minimum==null||Number(r.current_minimum)===0||
  (Number(r.current_minimum)!==Number(r.suggested_minimum)&&choices[r.id]?.minimum==="update")||
  r.current_maximum==null||
  (Number(r.current_maximum)!==Number(r.suggested_maximum)&&choices[r.id]?.maximum==="update")
 ).map((r:Row)=>r.id));
 async function call(action:string,data:Row={}) {
  const r=await db.rpc("material_minimum_stock",{p_company:company,p_action:action,p_data:data});
  if(r.error)throw r.error;return r.data;
 }
 function setChoice(id:string,key:"minimum"|"maximum",value:string) {
  setChoices(old=>({...old,[id]:{...old[id],[key]:value}}));
 }
 function closeDialog() {
  setPlan(null);
  setResult(null);
  state.setError("");
 }
 return <>
  {renderTrigger(<AppButton iconKey="action.calculate" className="secondary" disabled={state.busy||!state.canWrite} onClick={()=>state.run(async()=>{
   setResult(null);setChoices({});setPlan(await call("preview"));
  })}>Calcular mínimos</AppButton>)}
  {(plan||result||state.error)&&<div className="overlay"><section className="modal operations-dialog inventory-minmax-dialog admin-scroll-dialog" role="dialog" aria-modal="true" aria-label="Inventarios mínimos y máximos" aria-busy={state.busy}>
   <header className="hierarchy-toolbar inventory-minmax-header"><h2>Inventarios mínimos y máximos</h2><AdminClose label="Cerrar cálculo de inventario" disabled={state.busy} onClose={closeDialog}/></header>
   <div className="inventory-minmax-body" data-admin-scroll>
    {state.error&&<p className="error" role="alert"><AppIcon name="status.error"/>{state.error}</p>}
    {result?<><h3>Cálculo finalizado</h3><dl className="settings-grid inventory-minmax-result">{[["Materiales procesados","processed"],["Mínimos asignados","assigned_minimum"],["Mínimos actualizados","updated_minimum"],["Máximos asignados","assigned_maximum"],["Máximos actualizados","updated_maximum"],["Valores conservados","kept"],["Materiales sin fórmulas vigentes","unused"],["Materiales con errores","errors"]].map(([label,key])=><div key={key}><dt>{label}</dt><dd><strong>{result[key]}</strong></dd></div>)}</dl></>:plan&&<>
    <p className="inventory-minmax-description">Cálculo basado en las fórmulas vigentes de productos activos, incluyendo materiales, empaques e insumos auxiliares.</p>
    <p className="inventory-minmax-description">Los valores existentes se conservan salvo que selecciones actualizarlos. Las existencias y el Kardex no cambian.</p>
    <div className="inventory-minmax-summary" aria-live="polite">
     <div><span>Mínimo</span><strong>{plan.minimum_batches} lotes</strong></div>
     <div><span>Máximo</span><strong>{plan.maximum_batches} lotes</strong></div>
     <div><span>Materiales</span><strong>{plan.rows.length}</strong></div>
     <div><span>Por revisar</span><strong>{differences.length}</strong></div>
     <div><span>Cambios por guardar</span><strong>{changingMaterials.size}</strong></div>
    </div>
    {differences.length>0&&<><div className="form-actions inventory-minmax-general-actions"><AppButton className="secondary" iconKey="action.refresh" disabled={state.busy} onClick={()=>setChoices(Object.fromEntries(differences.map((r:Row)=>[r.id,{minimum:"update",maximum:"update"}]))) }>Actualizar todos</AppButton><AppButton className="secondary" iconKey="action.confirm" disabled={state.busy} onClick={()=>setChoices({})}>Mantener valores existentes</AppButton></div>
     <div className="table-wrap inventory-minmax-table-wrap"><ResponsiveTable className="inventory-minmax-table" mobileTable={false} showAllMobileFields><thead><tr><th>Material</th><th>Mínimo actual</th><th>Mínimo sugerido</th><th>Acción mínimo</th><th>Máximo actual</th><th>Máximo sugerido</th><th>Acción máximo</th></tr></thead><tbody>{differences.map((r:Row)=><tr key={r.id}>
      <td className="minimum-material-identity">{r.sku&&<small>{r.sku}</small>}<strong>{r.name}</strong></td>
      <td data-sort-value={r.current_minimum}>{num(r.current_minimum)} {r.unit}</td>
      <td className="minimum-suggested" data-sort-value={r.suggested_minimum}>{num(r.suggested_minimum)} {r.unit}</td>
      <td><SearchSelect aria-label={"Acción para el mínimo de "+r.name} value={choices[r.id]?.minimum||"keep"} disabled={state.busy} onChange={e=>setChoice(r.id,"minimum",e.target.value)}><option value="update">Actualizar</option><option value="keep">Mantener</option></SearchSelect></td>
      <td data-sort-value={r.current_maximum}>{num(r.current_maximum)} {r.unit}</td>
      <td className="minimum-suggested" data-sort-value={r.suggested_maximum}>{num(r.suggested_maximum)} {r.unit}</td>
      <td><SearchSelect aria-label={"Acción para el máximo de "+r.name} value={choices[r.id]?.maximum||"keep"} disabled={state.busy} onChange={e=>setChoice(r.id,"maximum",e.target.value)}><option value="update">Actualizar</option><option value="keep">Mantener</option></SearchSelect></td>
     </tr>)}</tbody></ResponsiveTable></div>
    </>}
    {plan.rows.some((r:Row)=>r.error)&&<><h3>Materiales que se conservarán sin cambios por errores</h3><div className="table-wrap inventory-minmax-table-wrap"><ResponsiveTable className="inventory-minmax-table" mobileTable={false} showAllMobileFields><thead><tr><th>Material</th><th>Motivo</th></tr></thead><tbody>{plan.rows.filter((r:Row)=>r.error).map((r:Row)=><tr key={r.id}><td className="minimum-material-identity">{r.sku&&<small>{r.sku}</small>}<strong>{r.name}</strong></td><td>{r.error}</td></tr>)}</tbody></ResponsiveTable></div></>}
    </>}
   </div>
   {plan&&<footer className="inventory-minmax-footer"><strong>{changingMaterials.size} materiales cambiarán</strong><div className="form-actions"><AppButton className="secondary" disabled={state.busy} onClick={()=>setPlan(null)}>Cancelar</AppButton><AppButton iconKey="action.save" disabled={state.busy} onClick={()=>state.run(async()=>{const r=await call("apply",{token:plan.token,choices});setResult(r);setPlan(null);await onSaved();})}>Guardar cambios</AppButton></div></footer>}
  </section></div>}
 </>;
}
