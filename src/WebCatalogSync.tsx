import { useEffect, useState } from "react";
import { AppButton } from "./AppIcon";
import { request } from "./commerce";

type Sync = { automatic: boolean; hours: number; next_at: string | null;
  last_success: string | null; status: "pending" | "running" | "completed" | "error"; error: string | null };
const labels = {pending:"Pendiente",running:"En proceso",completed:"Completada",error:"Error"};
const format = (date: string | null) => date
  ? new Intl.DateTimeFormat("es-GT",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Guatemala"}).format(new Date(date))
  : "—";

export default function WebCatalogSync({company,onDirty}: {company:string;onDirty:(dirty:boolean)=>void}) {
  const [sync,setSync] = useState<Sync>();
  const [automatic,setAutomatic] = useState(true);
  const [hours,setHours] = useState("2");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const dirty = !!sync && (sync.automatic!==automatic || String(sync.hours)!==hours);
  useEffect(()=>onDirty(dirty),[dirty,onDirty]);
  useEffect(()=>{
    let live=true;
    request("web_catalog_sync_admin",{p_company:company}).then((value:Sync)=>{
      if (!live) return;
      setSync(value);setAutomatic(value.automatic);setHours(String(value.hours));
    }).catch(()=>{if(live)setError("No se pudo consultar la sincronización.");});
    return ()=>{live=false;};
  },[company]);
  async function run(action:"save"|"request"|"read") {
    setBusy(true);setError("");setNotice("");
    try {
      const value:Sync = await request("web_catalog_sync_admin",{p_company:company,p_action:action,
        ...(action==="save"?{p_automatic:automatic,p_hours:Number(hours)}:{})});
      setSync(value);
      if (action==="save") {setAutomatic(value.automatic);setHours(String(value.hours));setNotice("Configuración guardada.");}
      if (action==="request") setNotice(value.status==="running" ? "Ya hay una actualización en proceso." : "Actualización solicitada.");
    } catch {setError("No se pudo completar la operación de sincronización.");}
    finally {setBusy(false);}
  }
  return <section>
    <h3>Sincronización del catálogo web</h3>
    {error && <p role="alert" className="error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {sync ? <>
      <form data-dirty-managed onSubmit={event=>{event.preventDefault();void run("save");}}>
        <fieldset className="settings-grid" disabled={busy}>
          <label><input type="checkbox" checked={automatic} onChange={event=>setAutomatic(event.target.checked)}/> Actualización automática</label>
          <label>Frecuencia (horas)<input type="number" required min="1" max="168" step="1" value={hours} onChange={event=>setHours(event.target.value)}/></label>
        </fieldset>
        <AppButton disabled={busy||!dirty}>Guardar sincronización</AppButton>
      </form>
      <dl>
        <dt>Última actualización exitosa</dt><dd>{format(sync.last_success)}</dd>
        <dt>Próxima actualización automática</dt><dd>{sync.automatic?format(sync.next_at):"Desactivada"}</dd>
        <dt>Estado</dt><dd>{labels[sync.status]}</dd>
      </dl>
      {sync.error && <p role="alert">{sync.error}</p>}
      <p>La actualización manual se procesa en la siguiente revisión de GitHub Actions, que se programa cada diez minutos.</p>
      <div className="actions">
        <AppButton type="button" disabled={busy||sync.status==="running"} onClick={()=>void run("request")}>Actualizar catálogo</AppButton>
        <AppButton type="button" className="secondary" disabled={busy} onClick={()=>void run("read")}>Consultar estado</AppButton>
      </div>
    </> : <AppButton type="button" disabled={busy} onClick={()=>void run("read")}>Consultar estado</AppButton>}
  </section>;
}
