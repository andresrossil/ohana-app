import { useEffect, useState, type FormEvent } from "react";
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

export default function WebAttributeSettings({company, mode, onDirty}: {
  company: string; mode: "groups" | "attributes"; onDirty:(dirty:boolean)=>void;
}) {
  const isGroup = mode === "groups";
  const title = isGroup ? "Grupos de atributos web" : "Atributos web";
  const [revision,setRevision] = useState(0);
  const {groups,attributes,error} = useWebAttributes(company,revision);
  const [draft,setDraft] = useState<Group | Attribute>();
  const [query,setQuery] = useState("");
  const [page,setPage] = useState(0);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const iconNames = availableIconNames.filter(name => name.includes(query.trim().toLowerCase().replace(/\s+/g,"-")));
  function change(changes: Partial<Attribute>) {
    setDraft(previous => previous && ({...previous,...changes}));
    onDirty(true);
  }
  function edit(row: Group | Attribute) { setDraft(row); setQuery(""); setPage(0); setMessage(""); onDirty(false); }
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
    <h2>{title}</h2>
    <button type="button" onClick={()=>edit(isGroup ? freshGroup : freshAttribute)}> {isGroup ? "Nuevo grupo" : "Nuevo atributo"}</button>
    {(error || message) && <p role="alert">{error || message}</p>}
    <div className="table-wrap"><ResponsiveTable><thead><tr><th>Nombre</th>{!isGroup && <th>Grupo</th>}<th>Orden</th><th>Estado</th><th>Acciones</th></tr></thead>
    <tbody>{(isGroup ? groups : attributes).map(row=><tr key={row.id}><td>{"icon" in row && <AttributeIcon icon={String(row.icon)} />} {row.name}</td>
      {"group_id" in row && <td>{groups.find(group=>group.id===row.group_id)?.name}</td>}
      <td data-sort-value={row.display_order}>{row.display_order}</td><td>{row.active?"Activo":"Inactivo"}</td>
      <td><button type="button" onClick={()=>edit(row)}>Editar</button></td></tr>)}</tbody></ResponsiveTable></div>
    {draft && <form onSubmit={save} data-dirty-managed>
      <fieldset className="compact-form-grid" disabled={busy}>
      <label>Nombre<input required maxLength={100} value={draft.name} onChange={e=>change({name:e.target.value})}/></label>
      <label>Orden<input type="number" min="0" max="2147483647" required value={draft.display_order} onChange={e=>change({display_order:e.target.valueAsNumber})}/></label>
      <label className="check-label"><input type="checkbox" checked={draft.active} onChange={e=>change({active:e.target.checked})}/> Activo</label>
      {attr && <>
        <label>Grupo<SearchSelect required value={attr.group_id} onChange={e=>change({group_id:e.target.value})}><option value="">Selecciona un grupo</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name}{g.active?"":" (inactivo)"}</option>)}</SearchSelect></label>
        <label className="check-label"><input type="checkbox" checked={attr.show_on_product} onChange={e=>change({show_on_product:e.target.checked})}/> Mostrar en ficha de producto</label>
        <label className="check-label"><input type="checkbox" checked={attr.use_as_filter} onChange={e=>change({use_as_filter:e.target.checked})}/> Utilizar como filtro del catálogo</label>
        <div className="form-wide">
          <p><AttributeIcon icon={attr.icon}/> {attr.name || "Vista previa"}</p>
          <label>Buscar icono<input type="search" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label>
          <div className="actions" style={{flexWrap:"wrap"}}>{iconNames.slice(page*24,page*24+24).map(icon=><button type="button" className="secondary" key={icon} title={icon} aria-label={icon} aria-pressed={attr.icon===icon} onClick={()=>change({icon})}><AttributeIcon icon={icon}/></button>)}</div>
          {page>0 && <button type="button" onClick={()=>setPage(page-1)}>Anterior</button>}
          {(page+1)*24<iconNames.length && <button type="button" onClick={()=>setPage(page+1)}>Siguiente</button>}
          <label>Cargar icono PNG o SVG<input type="file" accept=".png,.svg" onChange={async e=>{
            const file=e.target.files?.[0];
            if (!file) return;
            e.target.value="";
            setBusy(true);setMessage("");
            try { change({icon:await readIcon(file)}); }
            catch (problem) { setMessage((problem as Error).message); }
            finally {setBusy(false);}
          }}/></label>
        </div>
      </>}
      </fieldset>
      <div className="actions"><button disabled={busy}>Guardar</button><button type="button" disabled={busy} onClick={()=>{setDraft(undefined);setMessage("");onDirty(false);}}>Cancelar</button></div>
    </form>}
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
