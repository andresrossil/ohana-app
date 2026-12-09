import { useState, type ReactNode } from "react";
import { supabase as db } from "./client";
import { AppButton, AppIcon } from "./AppIcon";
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
 return <>
  {renderTrigger(<AppButton iconKey="action.calculate" className="secondary" disabled={state.busy||!state.canWrite} onClick={()=>state.run(async()=>{
   setResult(null);setChoices({});setPlan(await call("preview"));
  })}>Calcular m�nimos</AppButton>)}
  {(plan||result||state.error)&&<div className="overlay"><section className="modal operations-dialog" role="dialog" aria-modal="true" aria-label="Calcular inventarios m�nimos y m�ximos" aria-busy={state.busy}>
   <header className="hierarchy-toolbar"><h2>Inventarios m�nimos y m�ximos</h2><AppButton className="secondary" disabled={state.busy} onClick={()=>{setPlan(null);setResult(null);state.setError("");}}>Cerrar</AppButton></header>
   {state.error&&<p className="error" role="alert"><AppIcon name="status.error"/>{state.error}</p>}
   {result?<><h3>C�lculo finalizado</h3><dl className="settings-grid">{[["Materiales procesados","processed"],["M�nimos asignados","assigned_minimum"],["M�nimos actualizados","updated_minimum"],["M�ximos asignados","assigned_maximum"],["M�ximos actualizados","updated_maximum"],["Valores conservados","kept"],["Materiales sin f�rmulas vigentes","unused"],["Materiales con errores","errors"]].map(([label,key])=><div key={key}><dt>{label}</dt><dd><strong>{result[key]}</strong></dd></div>)}</dl></>:plan&&<>
    <p>Se consideran productos activos con una f�rmula vigente. Para cada material se suman las cantidades requeridas por todas esas f�rmulas, incluidos empaques e insumos auxiliares. Las cantidades se convierten a la unidad de inventario del material.</p>
    <p>Los m�nimos vac�os o en cero y los m�ximos vac�os se asignan al guardar. Los valores existentes se conservan salvo que elijas actualizarlos. Las existencias y el Kardex no cambian.</p>
    <p><strong>M�nimo: {plan.minimum_batches} lotes � M�ximo: {plan.maximum_batches} lotes � {plan.rows.length} materiales � {differences.length} con valores por revisar � {changingMaterials.size} cambiar�n al guardar</strong></p>
    {differences.length>0&&<><div className="form-actions"><AppButton className="secondary" disabled={state.busy} onClick={()=>setChoices(Object.fromEntries(differences.map((r:Row)=>[r.id,{minimum:"update",maximum:"update"}]))) }>Actualizar todos</AppButton><AppButton className="secondary" disabled={state.busy} onClick={()=>setChoices({})}>Mantener valores existentes</AppButton></div>
     <div className="table-wrap"><ResponsiveTable><thead><tr><th>Material</th><th>M�nimo actual</th><th>M�nimo sugerido</th><th>Acci�n m�nimo</th><th>M�ximo actual</th><th>M�ximo sugerido</th><th>Acci�n m�ximo</th></tr></thead><tbody>{differences.map((r:Row)=><tr key={r.id}>
      <td>{r.sku} � {r.name}</td>
      <td data-sort-value={r.current_minimum}>{num(r.current_minimum)} {r.unit}</td>
      <td data-sort-value={r.suggested_minimum}>{num(r.suggested_minimum)} {r.unit}</td>
      <td><SearchSelect aria-label={`Acci�n para el m�nimo de ${r.name}`} value={choices[r.id]?.minimum||"keep"} disabled={state.busy} onChange={e=>setChoice(r.id,"minimum",e.target.value)}><option value="update">Actualizar</option><option value="keep">Mantener</option></SearchSelect></td>
      <td data-sort-value={r.current_maximum}>{num(r.current_maximum)} {r.unit}</td>
      <td data-sort-value={r.suggested_maximum}>{num(r.suggested_maximum)} {r.unit}</td>
      <td><SearchSelect aria-label={`Acci�n para el m�ximo de ${r.name}`} value={choices[r.id]?.maximum||"keep"} disabled={state.busy} onChange={e=>setChoice(r.id,"maximum",e.target.value)}><option value="update">Actualizar</option><option value="keep">Mantener</option></SearchSelect></td>
     </tr>)}</tbody></ResponsiveTable></div>
    </>}
    {plan.rows.some((r:Row)=>r.error)&&<><h3>Materiales que se conservar�n sin cambios por errores</h3><div className="table-wrap"><ResponsiveTable><thead><tr><th>Material</th><th>Motivo</th></tr></thead><tbody>{plan.rows.filter((r:Row)=>r.error).map((r:Row)=><tr key={r.id}><td>{r.sku} � {r.name}</td><td>{r.error}</td></tr>)}</tbody></ResponsiveTable></div></>}
    <div className="form-actions"><AppButton disabled={state.busy} onClick={()=>state.run(async()=>{const r=await call("apply",{token:plan.token,choices});setResult(r);setPlan(null);await onSaved();})}>Guardar m�nimos y m�ximos</AppButton><AppButton className="secondary" disabled={state.busy} onClick={()=>setPlan(null)}>Cancelar</AppButton></div>
   </>}
  </section></div>}
 </>;
}

