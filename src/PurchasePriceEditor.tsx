import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AppButton } from "./AppIcon";
import BusinessPartners from "./BusinessPartners";
import PurchasePriceHistory, { precisePrice, priceOrigins } from "./PurchasePriceHistory";
import SearchSelect from "./SearchSelect";
import { request } from "./commerce";
import { useOperation, type Row } from "./operations";

export default function PurchasePriceEditor({ company, article, supplier, offer, price, currency, units, onSaved, onSupplier }: {
  company:string; article:Row; supplier:string; offer?:Row; price:string; currency:string; units:Row[];
  onSaved:(id:string)=>Promise<void>; onSupplier:(id:string)=>Promise<void>;
}) {
  const state=useOperation(company,"catalog");
  const [manage,setManage]=useState(false);
  const [edit,setEdit]=useState(false);
  const [create,setCreate]=useState(false);
  const [pack,setPack]=useState({name:"",unit:"",quantity:"1",origin:"manual"});
  useEffect(()=>{
    let active=true;
    request("company_permission",{p_company:company,p_action:"manage"})
      .then(value=>{if(active)setManage(value===true);}).catch(()=>{});
    return()=>{active=false;};
  },[company]);
  useEffect(()=>{setEdit(false);state.setError("");},[article.id,supplier,offer?.id]);
  const base=units.find(unit=>unit.id===(article.base_unit_id??article.unit_id));
  const factor=Number(units.find(unit=>unit.id===pack.unit)?.base_factor)/Number(base?.base_factor);
  const configured=price!==""&&Number.isFinite(Number(price))&&Number(price)>=0;
  const complete=!!supplier&&configured&&!!pack.unit&&Number(pack.quantity)>0&&!!pack.name.trim();
  return <>
    <div className="actions">
      <PurchasePriceHistory company={company} material={article.id} name={article.name}/>
      {manage&&<AppButton type="button" className="secondary" onClick={()=>setCreate(true)}>Nuevo proveedor</AppButton>}
      {state.canWrite&&<AppButton type="button" className="secondary" disabled={!supplier||!configured} onClick={()=>{
        setPack({name:offer?.presentation??"", unit:offer?.unit_id??article.unit_id, quantity:String(offer?.quantity??1),origin:"manual"});
        setEdit(value=>!value);
      }}>Actualizar precio vigente en el maestro</AppButton>}
    </div>
    {create&&createPortal(<BusinessPartners company={company} partnerType="supplier" onDirty={()=>{}} onSaved={async()=>{}}
      inlineCreate={{close:()=>setCreate(false),saved:id=>{setCreate(false);void onSupplier(id).catch(error=>state.setError(error.message));}}}/>,
      document.querySelector(".chrome-shell")??document.body)}
    {state.error&&<p role="alert">{state.error}</p>}
    {state.notice&&<p role="status">{state.notice}</p>}
    {edit&&<fieldset disabled={state.busy}>
      <legend>Actualizar precio vigente en el maestro</legend>
      <div className="commercial-fields">
        <label>Presentación<input maxLength={160} readOnly={!!offer} value={pack.name} onChange={e=>setPack({...pack,name:e.target.value})}/></label>
        <label>Unidad de la presentación<SearchSelect disabled={!!offer} value={pack.unit} onChange={e=>setPack({...pack,unit:e.target.value})}>
          <option value="">Seleccionar</option>{units.filter(unit=>unit.dimension===base?.dimension).map(unit=>
            <option key={unit.id} value={unit.id}>{unit.name}</option>)}
        </SearchSelect></label>
        <label>Unidades por presentación<input type="number" min="0.00000001" step="any" readOnly={!!offer} value={pack.quantity}
          onChange={e=>setPack({...pack,quantity:e.target.value})}/></label>
        <label>Origen<SearchSelect value={pack.origin} onChange={e=>setPack({...pack,origin:e.target.value})}>
          {["manual","quotation"].map(origin=><option key={origin} value={origin}>{priceOrigins[origin]}</option>)}
        </SearchSelect></label>
      </div>
      <p>{precisePrice(price,currency)} por presentación{factor>0&&Number(pack.quantity)>0&&
        <> · {precisePrice(Number(price)/(Number(pack.quantity)*factor),currency)} / {article.unit}</>}</p>
      <AppButton type="button" disabled={!complete} onClick={()=>void state.run(async()=>{
        const id=await request("update_purchase_price",{p_company:company,p_data:{
          material:article.id,supplier,unit:pack.unit,presentation:offer?.id??"",name:pack.name,
          quantity:pack.quantity,price,currency,origin:pack.origin,
        }});
        await onSaved(id);
        setEdit(false);
        state.setNotice("Precio vigente guardado.");
      })}>Guardar precio vigente</AppButton>
    </fieldset>}
  </>;
}
