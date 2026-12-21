import { renderOrderPDF } from "./render-order-pdf.ts";

const company="a660e7dc-bdc5-4f7c-a9bb-02946ef3fe70";
const origins=new Set(["https://ohananatural.com","https://andresrossil.github.io"]);
const url=Deno.env.get("SUPABASE_URL") || "";
const publicKey=Deno.env.get("SUPABASE_ANON_KEY") || "";
const privateKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const brevo=Deno.env.get("BREVO_API_KEY");
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const orderNumber=/^[A-Z0-9]+-[0-9]+$/i;

function rpc(name:string,data:unknown,authorization:string,key=publicKey) {
  return fetch(url+"/rest/v1/rpc/"+name,{method:"POST",
    headers:{apikey:key,Authorization:authorization,"Content-Type":"application/json"},
    body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});
}

async function getDocument(number:string,receipt:string|null,bearer:string,documentCompany=company){
  const r=await rpc("web_order_document_v1",{p_company:documentCompany,p_number:number,p_guest_receipt:receipt},bearer);
  return r.ok ? await r.json() : null;
}

async function sendOrder(number:string,receipt:string,bearer:string){
  if(!brevo||!privateKey)return;
  try {
    const doc=await getDocument(number,receipt,bearer);
    if(!doc)return;
    const pdf=await renderOrderPDF(doc);
    const claim=await rpc("claim_web_order_confirmation_email",{p_company:company,p_number:number,p_receipt:receipt},
      "Bearer "+privateKey,privateKey);
    if(!claim.ok)return;
    const recipient=await claim.json();
    if(!recipient)return;
    let attachment="";
    for(let i=0;i<pdf.length;i+=8192)attachment+=String.fromCharCode(...pdf.subarray(i,i+8192));
    const textContent=[
      "¡Gracias por tu pedido, "+recipient.name+"!",
      "Hemos recibido correctamente tu pedido #"+number+".",
      "Adjuntamos el documento de tu pedido con el detalle de los productos, importes e información de entrega.",
      ...(doc.order.web_shipping_pending?["El envío está por confirmar. El importe del documento no incluye el costo de envío."]:[]),
      "Nuestro equipo se pondrá en contacto contigo para coordinar la entrega.",
      "Gracias por confiar en OHANA.",
    ].join("\n\n");
    const result=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",
      headers:{"api-key":brevo,"Content-Type":"application/json",accept:"application/json"},
      body:JSON.stringify({sender:{email:"contacto@ohananatural.com",name:"OHANA"},to:[{email:recipient.email}],
        subject:"Confirmación de tu pedido OHANA #"+number,textContent,
        attachment:[{name:"OHANA-"+number+".pdf",content:btoa(attachment)}]}),
      signal:AbortSignal.timeout(10000)});
    if(!result.ok)console.error("Brevo order email failed",result.status);
    else console.info("Brevo order email accepted",result.status);
  }catch {console.error("Order PDF email failed");}
}

Deno.serve(async (request:Request)=>{
  const origin=request.headers.get("Origin")||"";
  if(!origins.has(origin))return new Response(null,{status:403});
  const headers={"Access-Control-Allow-Origin":origin,"Vary":"Origin",
    "Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type",
    "Cache-Control":"no-store"};
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(request.method!=="POST")return new Response(null,{status:405,headers});
  const authorization=request.headers.get("Authorization")||"Bearer "+publicKey;
  try{
    if(Number(request.headers.get('Content-Length')||0)>26000)return new Response(null,{status:413,headers});
    const bodyText=await request.text();
    if(bodyText.length>26000)return new Response(null,{status:413,headers});
    const data=JSON.parse(bodyText);
    const receipt=typeof data.receipt==="string"&&uuid.test(data.receipt)?data.receipt:null;
    if(data.action==="confirm"&&receipt&&origin==="https://ohananatural.com"){
      const result=await rpc("web_confirm_order_v1",{p_company:company,p_key:receipt,p_data:data.order},authorization);
      const responseText=await result.text();
      if(result.ok){
        const confirmation=JSON.parse(responseText);
        if(typeof confirmation.number==="string"&&orderNumber.test(confirmation.number)){
          EdgeRuntime.waitUntil(sendOrder(confirmation.number,receipt,authorization));
        }
      }
      return new Response(responseText,{status:result.status,headers:{...headers,"Content-Type":"application/json"}});
    }
    if(data.action==="pdf"&&typeof data.number==="string"&&orderNumber.test(data.number)){
      const documentCompany=origin==="https://andresrossil.github.io"&&typeof data.company==="string"&&/^[0-9a-f-]{36}$/i.test(data.company)
        ? data.company : company;
      const doc=await getDocument(data.number,receipt,authorization,documentCompany);
      if(!doc)return new Response(null,{status:404,headers});
      const pdf=await renderOrderPDF(doc);
      return new Response(pdf,{headers:{...headers,"Content-Type":"application/pdf",
        "Content-Disposition":'attachment; filename="OHANA-'+data.number+'.pdf"'}});
    }
    return new Response(null,{status:400,headers});
  }catch{
    return new Response(null,{status:500,headers});
  }
});