import { useState } from "react";
import { AppIcon } from "./AppIcon";
import { curingCount, summarizeCuringProducts } from "./CuringProduction";
import { useMaterialTypes } from "./MaterialTypesContext";
import { materialTypeName } from "./material-types-model";
import { SearchField } from "./PoolControls";
import ResponsiveTable from "./ResponsiveTable";
import type { Row } from "./operations";

const filters = [
  ["available","Con existencia disponible"],["empty","Sin existencia disponible"],
  ["low","Bajo inventario mínimo"],["reserved","Con reservas"],["curing","En curación"],
] as const;
type Filter = typeof filters[number][0];
type Estimate = ReturnType<typeof summarizeCuringProducts>[number][1];
const normalize=(value:unknown)=>String(value??"").normalize("NFD").replace(/\p{M}/gu,"").toLocaleLowerCase("es-GT");
const sortName=new Intl.Collator("es-GT",{numeric:true,sensitivity:"base"});
const number=new Intl.NumberFormat("es-GT",{maximumFractionDigits:8});
const estimateText=(estimate:Estimate)=>estimate.known?curingCount.format(estimate.total)+(estimate.missing?" · Total parcial":""):"Sin estimación";

export default function InventoryStock({balances,variants,minimums,curingProducts,productionRead,curingError,query,onQuery}:{
  balances:Row[];variants:Row[];minimums:{materials:Row[];products:Row[]};
  curingProducts:[string,Estimate][];productionRead:boolean;curingError:boolean;query:string;onQuery:(s:string)=>void;
}){
  const types=useMaterialTypes();
  const [category,setCategory]=useState("all");
  const [selected,setSelected]=useState<Filter[]>([]);
  const variantById=new Map(variants.map(v=>[v.id,v]));
  const materialMin=new Map(minimums.materials.map(m=>[m.id,Number(m.minimum_stock)]));
  const productMin=new Map(minimums.products.map(p=>[p.id,Number(p.minimum_stock)]));
  const theoretical=new Map(curingProducts);
  const sums=new Map<string,number>();
  for(const row of balances){
    const productId=row.item_kind==="variant"?variantById.get(row.item_id)?.product_id:undefined;
    if(productId)sums.set(productId,(sums.get(productId)??0)+Number(row.available));
  }
  const search=normalize(query.trim());
  const rows=balances.flatMap(row=>{
    const product=row.item_kind==="variant";
    const variant=product?variantById.get(row.item_id):undefined;
    const productId=variant?.product_id;
    const [name,...presentation]=String(row.name).split(" · ");
    const variantLabel=product?presentation.join(" · "):"";
    const label=product?"Producto":materialTypeName(row.classification,types)||"Sin clasificación";
    const kind=product?"products":row.classification==="Material de empaque"?"packaging":"materials";
    const registered=Number(row.blocked),reserved=Number(row.reserved),available=Number(row.available);
    const estimate=productId?theoretical.get(productId):undefined;
    const min=product?productMin.get(productId):materialMin.get(row.item_id);
    const low=min!=null&&(product?(sums.get(productId)??0):available)<min;
    if(category!=="all"&&kind!==category)return [];
    if(!normalize([row.name,row.sku,row.barcode,variant?.name,variant?.sku,variant?.barcode,label].join(" ")).includes(search))return [];
    const matches:Record<Filter,boolean>={available:available>0,empty:available<=0,low,reserved:reserved>0,curing:(product&&registered>0)||!!estimate};
    if(!selected.every(filter=>filter==="available"||filter==="empty"||matches[filter]))return [];
    if((selected.includes("available")||selected.includes("empty"))&&!selected.some(filter=>(filter==="available"||filter==="empty")&&matches[filter]))return [];
    return [{row,product,name:product?name:row.name,variantLabel,label,registered,reserved,available,estimate,low}];
  }).sort((a,b)=>sortName.compare(a.name,b.name)||sortName.compare(a.variantLabel,b.variantLabel));
  // The production estimate belongs to the product, so avoid counting it once per variant in the desktop table.
  const estimatedRows=curingProducts.filter(([id,estimate])=>
    (category==="all"||category==="products")&&selected.every(filter=>filter==="curing")&&
    (normalize(estimate.name).includes(search)||variants.some(v=>v.product_id===id&&normalize([v.name,v.sku,v.barcode].join(" ")).includes(search)))
  ).sort(([,a],[,b])=>sortName.compare(a.name,b.name));
  const visibleEstimates=estimatedRows.filter(([id])=>!rows.some(({row})=>variantById.get(row.item_id)?.product_id===id));
  const stockTone=(available:number,low:boolean)=>available<=0?"negative":low?"warning":"positive";
  const amount=(value:number,unit:string,tone?:string)=><strong data-stock-tone={tone}>{number.format(value)} {unit}</strong>;
  return <section className="inventory-stock" aria-label="Consulta de existencias">
    <SearchField aria-label="Buscar existencias" placeholder="Artículo, SKU, variante o código de barras" value={query} onChange={e=>onQuery(e.target.value)}/>
    <div className="inventory-filters" role="group" aria-label="Clasificación">
      {[["all","Todos"],["materials","Materiales"],["packaging","Empaques"],["products","Productos"]].map(([key,label])=>
        <button type="button" className="secondary" key={key} aria-pressed={category===key} onClick={()=>setCategory(key)}>{label}</button>)}
    </div>
    <details className="inventory-filter-settings"><summary>Filtros adicionales{selected.length? " ("+selected.length+")":""}</summary>
      <div>{filters.map(([key,label])=><label key={key}><input type="checkbox" checked={selected.includes(key)} onChange={e=>setSelected(old=>e.target.checked?[...old,key]:old.filter(x=>x!==key))}/>{label}</label>)}</div>
    </details>
    {productionRead&&curingError&&<p role="status">No se pudieron consultar las unidades teóricas en curación.</p>}
    <div className="inventory-stock-table table-wrap"><ResponsiveTable>
      <thead><tr><th>Artículo y variante</th><th>SKU</th><th>Clasificación</th><th>Físico</th><th>Curación registrada</th>{productionRead&&<th>Curación teórica</th>}<th>Reservado</th><th>Disponible</th><th>UM</th></tr></thead>
      <tbody>
        {[...rows.map(item=>({name:item.name,variant:item.variantLabel,node:<tr key={item.row.item_kind+item.row.item_id}>
          <td><strong>{item.name}</strong>{item.variantLabel&&<small>{item.variantLabel}</small>}</td><td>{item.row.sku||"—"}</td><td>{item.label}</td>
          <td data-sort-value={item.row.on_hand}>{number.format(Number(item.row.on_hand))}</td>
          <td data-sort-value={item.product?item.registered:undefined} data-stock-tone={item.registered>0?"curing":"neutral"}>{item.product?number.format(item.registered):"—"}</td>
          {productionRead&&<td>—</td>}
          <td data-sort-value={item.reserved} data-stock-tone={item.reserved>0?"warning":"neutral"}>{number.format(item.reserved)}</td>
          <td data-sort-value={item.available}><strong data-stock-tone={stockTone(item.available,item.low)}>{number.format(item.available)}</strong></td><td>{item.row.unit}</td>
        </tr>})),...estimatedRows.map(([id,estimate])=>({name:estimate.name,variant:"",node:<tr key={"estimate:"+id}>
          <td>{estimate.name}<small>Estimación por producto</small></td><td>—</td><td>Producto</td><td>—</td><td>—</td>
          <td data-sort-value={estimate.known?estimate.total:undefined} data-stock-tone={estimate.total>0?"curing":"neutral"}>{estimateText(estimate)}</td><td>—</td><td>—</td><td>ud</td>
        </tr>}))].sort((a,b)=>sortName.compare(a.name,b.name)||sortName.compare(a.variant,b.variant)).map(item=>item.node)}
      </tbody>
    </ResponsiveTable></div>
    <div className="inventory-stock-cards">
      {rows.map(({row,product,name,variantLabel,label,registered,reserved,available,estimate,low})=><article className="inventory-stock-card" key={row.item_kind+row.item_id}>
        <h2>{name}</h2>
        <small>{[row.sku,label,variantLabel].filter(Boolean).join(" · ")}</small>
        <dl><div><dt>Físico</dt><dd>{amount(Number(row.on_hand),row.unit)}</dd></div>
          <div><dt>Reservado</dt><dd>{amount(reserved,row.unit,reserved>0?"warning":"neutral")}</dd></div>
          <div><dt>Disponible</dt><dd>{amount(available,row.unit,stockTone(available,low))}</dd></div></dl>
        {product&&registered>0&&<small data-stock-tone="curing">En curación · {number.format(registered)} {row.unit}</small>}
        {product&&registered===0&&estimate?.known&&estimate.total>0?<small data-stock-tone="curing">Curación teórica del producto · {estimateText(estimate)} ud</small>:null}
        {(product||row.barcode)&&<details className="inventory-card-details">
          <summary aria-label={"Detalles de "+row.name} title="Detalles"><AppIcon name="action.collapse"/></summary>
          {product&&<p>Curación registrada · {number.format(registered)} {row.unit}</p>}
          {product&&productionRead&&<p>Curación teórica del producto · {estimate?estimateText(estimate)+(estimate.known?" ud":""):"—"}</p>}
          {row.barcode&&<p>Código de barras · {row.barcode}</p>}
        </details>}
      </article>)}
      {visibleEstimates.map(([id,estimate])=><article className="inventory-stock-card" key={"estimate:"+id}>
        <h2>{estimate.name}</h2><small>Producto · Estimación por producto</small>
        {estimate.known>0&&<small data-stock-tone="curing">En curación teórica · {estimateText(estimate)} ud</small>}
        <details className="inventory-card-details"><summary aria-label={"Detalles de "+estimate.name}><AppIcon name="action.collapse"/></summary>
          <p>Curación teórica · {estimateText(estimate)}{estimate.known?" ud":""}</p></details>
      </article>)}
    </div>
    {!rows.length&&!estimatedRows.length&&<p className="empty">No hay existencias para esta búsqueda y filtros.</p>}
  </section>;
}
