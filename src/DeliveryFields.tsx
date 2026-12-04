import SearchSelect from "./SearchSelect";
import MoneyInput from "./MoneyInput";
import AutoTextarea from "./AutoTextarea";
import { deliveryStatus } from "./delivery-model";
import type { Row } from "./operations";
import { applyCourierChoice, applyDeliveryAddress, deliveryTariff, syncShippingCost } from "./delivery-address";

export default function DeliveryFields({value,options,onChange,currency="GTQ",customerId="",showNotes=true}:{value:Row;options:Row;onChange:(v:Row)=>void;currency?:string;customerId?:string;showNotes?:boolean}) {
  const courier=options.couriers?.find((c:Row)=>c.id===value.courier_id);
  const addresses=(options.addresses||[]).filter((a:Row)=>a.partner_id===customerId);
  const destination=courier?.mode==="zone"?String(value.zone||""):courier?.mode==="department"?value.department||"":"general";
  const tariff=deliveryTariff({...value,destination},options);
  function change(key:string,v:any){
    const next={...value,[key]:v};
    if(key==="kind" && v!=="courier") {next.courier_id="";next.destination="";next.shipping_cost="0";}
    if(key==="kind" && v==="pickup"){next.shipping_charged="0";next.payer="ohana";}
    if(key==="payer" && v==="customer")next.shipping_charged="0";
    if(key==="shipping_cost" || key==="payer" || key==="kind" || key==="free_shipping")Object.assign(next,syncShippingCost(next));
    if(key==="courier_id") Object.assign(next,applyCourierChoice(value,v,options));
    onChange(next);
  }
  return <fieldset className="settings-grid delivery-fields"><legend>Mensajería y entrega</legend>
    <label>Tipo de entrega<SearchSelect value={value.kind} onChange={e=>change("kind",e.target.value)}><option value="pickup">Recoger pedido</option><option value="own">Entrega propia</option><option value="courier">Mensajería</option></SearchSelect></label>
    {value.kind==="courier"&&<>
      <label>Mensajería<SearchSelect required value={value.courier_id||""} onChange={e=>change("courier_id",e.target.value)}><option value="">Seleccionar mensajería</option>{options.couriers?.filter((c:Row)=>c.active||c.id===value.courier_id).map((c:Row)=><option key={c.id} value={c.id}>{c.name}{!c.active?" · Inactiva":""}</option>)}</SearchSelect></label>
      <label className="form-wide">Horario de entrega<AutoTextarea readOnly value={tariff?.delivery_schedule||""} placeholder={!courier?"Selecciona una mensajería":!destination?"Selecciona una dirección con zona o departamento":!tariff?"Sin tarifa disponible para esta dirección":"Horario no configurado para esta dirección"}/><small>Según la mensajería y la dirección del cliente.</small></label>
    </>}
    {value.kind!=="pickup"&&<>
      {(addresses.length>0||value.address_label)&&<label className="form-wide">Dirección del cliente<SearchSelect value={value.address_id||""} onChange={e=>{const a=addresses.find((a:Row)=>a.id===e.target.value);if(a)onChange(applyDeliveryAddress(value,a,options));else onChange({...value,address_id:"",address_label:""});}}><option value="">Usar una dirección guardada</option>{value.address_id&&value.address_label&&!addresses.some((a:Row)=>a.id===value.address_id)&&<option value={value.address_id}>{value.address_label} · Histórica</option>}{addresses.map((a:Row)=><option key={a.id} value={a.id}>{a.label}</option>)}</SearchSelect></label>}
      <label className="form-wide">Dirección completa<AutoTextarea required value={value.address||""} maxLength={2000} onChange={e=>change("address",e.target.value)}/></label>
      <div className="form-wide delivery-shipping-choice">
        <label>Costo de envío<MoneyInput currency={currency} required min="0" value={value.shipping_cost??""} onChange={e=>change("shipping_cost",e.target.value)}/></label>
        <label className="delivery-free-shipping">
          <input type="checkbox" checked={!!value.free_shipping} onChange={e=>change("free_shipping",e.target.checked)} />
          Envío gratis
        </label>
        <small>{value.free_shipping
          ? "El cliente no paga el envío. El costo se conserva para la liquidación."
          : value.shipping_cost==="" ? "Sin tarifa disponible. Ingresa el costo manualmente." : "Sugerido según la mensajería y la dirección. Puedes editarlo."}</small>
      </div>
      <label>Guía de envío · automática<input readOnly value={value.guide||""} placeholder="SIGLAS-NÚMERO DE PEDIDO"/><small>Usa las siglas de la empresa y el número definitivo del pedido al confirmarlo.</small></label>
    </>}
    <label>Estado de entrega<SearchSelect value={value.status||"pending"} onChange={e=>change("status",e.target.value)}>{Object.entries(deliveryStatus).map(([key,label])=><option key={key} value={key}>{label}</option>)}</SearchSelect></label>
    {showNotes && <label className="form-wide">Observaciones de entrega<AutoTextarea maxLength={2000} value={value.notes||""} onChange={e=>change("notes",e.target.value)}/></label>}
  </fieldset>;
}
