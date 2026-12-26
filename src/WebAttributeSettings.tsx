import { useEffect, useId, useState, type FormEvent } from "react";
import { AppButton } from "./AppIcon";
import CatalogBadge from "./CatalogBadge";
import "./web-attributes.css";
import { supabase } from "./client";
import LucideDynamic from "./LucideDynamic";
import { availableIconNames } from "./icon-names";
import SearchSelect from "./SearchSelect";
import ResponsiveTable from "./ResponsiveTable";
import FormSection from "./FormSection";

type Group = { id: string; name: string; display_order: number; active: boolean };
type Attribute = Group & { group_id: string; icon: string; show_on_product: boolean; use_as_filter: boolean };

function useWebAttributes(company: string, revision = 0) {
  const [data, setData] = useState<{groups: Group[]; attributes: Attribute[]}>({groups: [], attributes: []});
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void Promise.all([
      supabase.from("web_attribute_groups").select("id,name,display_order,active").eq("company_id", company).order("display_order").order("name"),
      supabase.from("web_attributes").select("id,name,display_order,active,group_id,icon,show_on_product,use_as_filter").eq("company_id", company).order("display_order").order("name"),
    ]).then(([groups, attributes]) => {
      if (!live) return;
      if (groups.error || attributes.error) setError("No se pudieron cargar los atributos web.");
      else { setData({groups: groups.data, attributes: attributes.data}); setError(""); }
    });
    return () => { live = false; };
  }, [company, revision]);
  return {...data, error};
}

function AttributeIcon({ icon }: { icon: string }) {
  return icon.startsWith("data:image/png;base64,")
    ? <img src={icon} alt="" width={22} height={22} style={{objectFit: "contain"}} />
    : <LucideDynamic name={icon} />;
}

async function readIcon(file: File) {
  if (file.size > 256 * 1024) throw Error("El icono debe pesar hasta 256 KB.");
  let input: Blob = file;
  if (/\.svg$/i.test(file.name)) {
    const source = await file.text();
    if (/<!DOCTYPE|<!ENTITY|<\?[^x]|<\?xml-stylesheet/i.test(source)) throw Error("El SVG contiene contenido no permitido.");
    const document = new DOMParser().parseFromString(source, "image/svg+xml");
    const root = document.documentElement;
    const elements = new Set(["svg","g","path","circle","ellipse","line","polyline","polygon","rect","title","desc"]);
    const geometry = /^(xmlns|viewBox|width|height|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|d|points|fill|fill-rule|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-dasharray|opacity|fill-opacity|stroke-opacity|transform)$/;
    if (root.localName !== "svg" || document.querySelector("parsererror") ||
        [root, ...root.querySelectorAll("*")].some(element =>
          element.namespaceURI !== "http://www.w3.org/2000/svg" || !elements.has(element.localName) ||
          [...element.attributes].some(attr => !geometry.test(attr.name) || /url\s*\(|[<>]/i.test(attr.value)))) {
      throw Error("Utiliza un SVG simple, sin scripts, estilos ni recursos externos.");
    }
    root.setAttribute("width", "128");
    root.setAttribute("height", "128");
    input = new Blob([new XMLSerializer().serializeToString(root)], {type:"image/svg+xml"});
  } else {
    const signature = new Uint8Array(await file.slice(0,8).arrayBuffer());
    if (signature.join(",") !== "137,80,78,71,13,10,26,10") throw Error("Selecciona un archivo PNG o SVG válido.");
  }
  const image = await createImageBitmap(input);
  try {
    if (!image.width || !image.height || image.width > 2048 || image.height > 2048) throw Error("Dimensiones de icono no válidas.");
    const canvas = window.document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const size = 96 / Math.max(image.width,image.height);
    canvas.getContext("2d")!.drawImage(image,(96-image.width*size)/2,(96-image.height*size)/2,image.width*size,image.height*size);
    return canvas.toDataURL("image/png");
  } finally { image.close(); }
}

const freshGroup = {id:"",name:"",display_order:0,active:true};
const freshAttribute = {...freshGroup,group_id:"",icon:"tag",show_on_product:true,use_as_filter:true};
const iconAliases: Record<string, string> = {
  users:"familia personas", baby:"niños bebés familia", "person-standing":"niños familia",
  leaf:"hoja naturaleza", sprout:"planta naturaleza", milk:"vaca leche ingredientes",
  droplet:"gota agua aceite", droplets:"gotas agua", moon:"luna noche descanso",
  sun:"sol día", heart:"corazón bienestar", "hand-heart":"corazón cuidado bienestar",
  "soap-dispenser-droplet":"jabón cuidado personal gota", "flower-2":"flor naturaleza",
  "perfume-bottle":"perfume cuidado personal", "beef":"vaca tallow sebo ingredientes",
  "sparkles":"brillo cuidado personal", shield:"protección bienestar", vegan:"vegano ingredientes",
};
const iconInventory = [...new Set([...Object.keys(iconAliases), ...availableIconNames])]
  .filter(name => availableIconNames.includes(name));
const normalizeIconSearch = (value: string) => value.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
const iconBatch = 72;

export default function WebAttributeSettings({company, mode, onDirty}: {
  company: string; mode: "groups" | "attributes"; onDirty:(dirty:boolean)=>void;
}) {
  const isGroup = mode === "groups";
  const title = isGroup ? "Grupos de atributos web" : "Atributos web";
  const [revision,setRevision] = useState(0);
  const {groups,attributes,error} = useWebAttributes(company,revision);
  const [draft,setDraft] = useState<Group | Attribute>();
  const [query,setQuery] = useState("");
  const [limit,setLimit] = useState(iconBatch);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const titleId = useId();
  const words = normalizeIconSearch(query).split(/\s+/);
  const iconNames = iconInventory.filter(name => {
    const terms = normalizeIconSearch(name + " " + (iconAliases[name] ?? ""));
    return words.every(word => terms.includes(word));
  });
  function change(changes: Partial<Attribute>) {
    setDraft(previous => previous && ({...previous,...changes}));
    onDirty(true);
  }
  function edit(row: Group | Attribute) { setDraft(row); setQuery(""); setLimit(iconBatch); setMessage(""); onDirty(false); }
  function close() { if (!busy) { setDraft(undefined); setMessage(""); onDirty(false); } }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const {id,...fields} = draft;
      const table = supabase.from(isGroup ? "web_attribute_groups" : "web_attributes");
      const payload = {...fields,company_id:company,name:fields.name.trim()};
      const result = id ? await table.update(payload).eq("company_id",company).eq("id",id).select("id").single()
        : await table.insert(payload).select("id").single();
      if (result.error) throw result.error;
      onDirty(false); setDraft(undefined); setRevision(value=>value+1);
    } catch (problem) { setMessage((problem as Error).message); }
    finally { setBusy(false); }
  }
  const attr = draft && "icon" in draft ? draft : null;
  return <section className="web-categories">
    <header className="admin-module-heading web-categories-heading">
      <h2>{title}</h2>
      <AppButton type="button" iconKey="action.add" onClick={()=>edit(isGroup ? freshGroup : freshAttribute)}>{isGroup ? "Nuevo grupo" : "Nuevo atributo"}</AppButton>
    </header>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="table-wrap"><ResponsiveTable className="web-category-table" showAllMobileFields aria-label={title}>
    <thead><tr>{!isGroup && <th>Icono</th>}<th>Nombre</th>{!isGroup && <th>Grupo</th>}<th>Orden</th>
      {!isGroup && <><th>Mostrar en ficha</th><th>Utilizar como filtro</th></>}<th>Estado</th><th>Acciones</th></tr></thead>
    <tbody>{(isGroup ? groups : attributes).map(row=><tr key={row.id}>
      {"icon" in row && <td data-sort-value={String(row.icon).startsWith("data:") ? "Personalizado" : String(row.icon)}><AttributeIcon icon={String(row.icon)} /></td>}
      <td className="web-category-name"><strong>{row.name}</strong></td>
      {"group_id" in row && <td>{groups.find(group=>group.id===row.group_id)?.name}</td>}
      <td data-sort-value={row.display_order}>{row.display_order}</td>
      {"show_on_product" in row && <><td>{row.show_on_product?"Sí":"No"}</td><td>{"use_as_filter" in row && row.use_as_filter?"Sí":"No"}</td></>}
      <td><CatalogBadge active={row.active} label={row.active?"Activo":"Inactivo"}/></td>
      <td className="web-category-action"><AppButton type="button" className="secondary catalog-icon-button" iconKey="action.edit" aria-label={`Editar ${row.name}`} title="Editar" onClick={()=>edit(row)}/></td>
    </tr>)}</tbody></ResponsiveTable></div>
    {draft && <div className="overlay compact-form-overlay">
      <section className="modal compact-form-dialog web-attribute-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header className="compact-form-header">
        <h2 id={titleId}>{isGroup ? draft.id ? "Editar grupo" : "Nuevo grupo" : draft.id ? "Editar atributo" : "Nuevo atributo"}</h2>
        <AppButton type="button" className="secondary catalog-icon-button" iconKey="action.cancel" aria-label="Cerrar ventana" disabled={busy} onClick={close}/>
      </header>
      <form className="compact-form" onSubmit={save} data-dirty-managed aria-busy={busy}>
      <div className="compact-form-body">
      {message && <p className="error" role="alert">{message}</p>}
      <fieldset className="web-category-fields" disabled={busy}>
      <label>Nombre<input required maxLength={100} value={draft.name} onChange={e=>change({name:e.target.value})}/></label>
      <label>Orden<input type="number" min="0" max="2147483647" required value={draft.display_order} onChange={e=>change({display_order:e.target.valueAsNumber})}/></label>
      <label className="check-label"><input type="checkbox" checked={draft.active} onChange={e=>change({active:e.target.checked})}/> Activo</label>
      {attr && <>
        <label>Grupo<SearchSelect required value={attr.group_id} onChange={e=>change({group_id:e.target.value})}><option value="">Selecciona un grupo</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name}{g.active?"":" (inactivo)"}</option>)}</SearchSelect></label>
        <label className="check-label"><input type="checkbox" checked={attr.show_on_product} onChange={e=>change({show_on_product:e.target.checked})}/> Mostrar en ficha de producto</label>
        <label className="check-label"><input type="checkbox" checked={attr.use_as_filter} onChange={e=>change({use_as_filter:e.target.checked})}/> Utilizar como filtro del catálogo</label>
        <div className="web-category-wide web-attribute-icons">
          <span className="web-attribute-preview" aria-label="Vista previa en OHANA WEB"><AttributeIcon icon={attr.icon}/> {attr.name || "Nombre del atributo"}</span>
          <label>Buscar icono<input type="search" value={query} onChange={e=>{setQuery(e.target.value);setLimit(iconBatch);}}/></label>
          <div className="web-attribute-gallery" key={query} role="region" aria-label="Galería de iconos" tabIndex={0}>
            <div className="web-attribute-grid">{iconNames.slice(0,limit).map(icon=><button type="button" className="secondary" key={icon} title={icon} aria-label={icon} aria-pressed={attr.icon===icon} onClick={()=>change({icon})}><AttributeIcon icon={icon}/></button>)}</div>
            {!iconNames.length && <p className="empty">Sin iconos para esta búsqueda.</p>}
            {limit<iconNames.length && <button type="button" className="secondary" onClick={()=>setLimit(limit+iconBatch)}>Ver más iconos</button>}
          </div>
          <label>{attr.icon.startsWith("data:") ? "Sustituir icono personalizado" : "Cargar icono PNG o SVG"}<input type="file" accept=".png,.svg" onChange={async e=>{
            const file=e.target.files?.[0];
            if (!file) return;
            e.target.value="";
            setBusy(true);setMessage("");
            try { change({icon:await readIcon(file)}); }
            catch (problem) { setMessage((problem as Error).message); }
            finally {setBusy(false);}
          }}/></label>
          {attr.icon.startsWith("data:") && <AppButton type="button" className="secondary" iconKey="action.cancel" onClick={()=>change({icon:freshAttribute.icon})}>Quitar icono personalizado</AppButton>}
        </div>
      </>}
      </fieldset>
      </div>
      <footer className="compact-form-footer web-attribute-footer">
        <AppButton type="button" className="secondary" disabled={busy} onClick={close}>Cancelar</AppButton>
        <AppButton type="submit" iconKey="action.save" disabled={busy}>Guardar</AppButton>
      </footer>
    </form></section></div>}
  </section>;
}

export function ProductWebAttributes({company,initial}: {company:string;initial:string[]}) {
  const {groups,attributes,error} = useWebAttributes(company);
  const [ids,setIds] = useState(initial);
  const [query,setQuery] = useState("");
  const search = query.trim().toLocaleLowerCase("es");
  return <div className="form-wide"><FormSection title="Atributos web" icon="module.prices">
    <label>Buscar atributos<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    {error && <p role="alert">{error}</p>}
    {ids.map(id=><input type="hidden" name="web_attribute_ids" key={id} value={id}/>)}
    {groups.map(group=>{
      const options=attributes.filter(a=>a.group_id===group.id && ((a.active&&group.active)||ids.includes(a.id))
        && (a.name+" "+group.name).toLocaleLowerCase("es").includes(search));
      return options.length>0 && <fieldset key={group.id}><legend>{group.name}</legend>
        {options.map(a=><label className="check-label" key={a.id}><input type="checkbox" checked={ids.includes(a.id)}
          disabled={(!a.active||!group.active)&&!ids.includes(a.id)}
          onChange={e=>setIds(previous=>e.target.checked ? [...previous,a.id] : previous.filter(id=>id!==a.id))}/>
          <AttributeIcon icon={a.icon}/>{a.name}{!a.active||!group.active?" (inactivo)":""}</label>)}
      </fieldset>;
    })}
    {ids.length>0 && <div><strong>Vista previa</strong><div className="actions" style={{flexWrap:"wrap"}}>
      {attributes.filter(a=>ids.includes(a.id)).map(a=><span key={a.id}><AttributeIcon icon={a.icon}/> {a.name}</span>)}
    </div></div>}
  </FormSection></div>;
}
