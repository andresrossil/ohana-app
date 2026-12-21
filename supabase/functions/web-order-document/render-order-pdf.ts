import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

const ink = rgb(.24,.17,.13);
const accent = rgb(.49,.24,.19);
const cream = rgb(.98,.96,.92);
const line = rgb(.85,.79,.72);
const dash = "—";
const money = (value: unknown) => "Q " + Number(value || 0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const text = (value: unknown) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g," ").replace(/[^\x20-\xff\u2013\u2014\u2022]/g,"?").trim();

export async function renderOrderPDF(doc: any) {
  const file = await PDFDocument.create();
  const regular = await file.embedFont(StandardFonts.Helvetica);
  const bold = await file.embedFont(StandardFonts.HelveticaBold);
  const serif = await file.embedFont(StandardFonts.TimesRomanBold);
  const o = doc.order, d = doc.delivery ?? {}, buyer = o.customer_snapshot ?? {};
  file.setTitle("Pedido " + text(o.commercial_order_number) + " · OHANA");
  let page = file.addPage([595.28,841.89]);
  let y = 798;
  const draw = (value:unknown,x:number,yy:number,size=10,font=regular,color=ink) =>
    page.drawText(text(value),{x,y:yy,size,font,color});
  const divider = (yy:number) => page.drawLine({start:{x:43,y:yy},end:{x:552,y:yy},color:line,thickness:.65});
  function wrap(value:unknown, width:number,size=10) {
    const lines:string[]=[];
    let current="";
    for(const word of text(value).split(/\s+/)){
      if(!word)continue;
      const candidate=current ? current+" "+word : word;
      if(regular.widthOfTextAtSize(candidate,size)<=width){current=candidate;continue;}
      if(current)lines.push(current);
      current="";
      for(const character of word){
        if(regular.widthOfTextAtSize(current+character,size)>width){lines.push(current);current="";}
        current+=character;
      }
    }
    if(current)lines.push(current);
    return lines;
  }
  function nextPage(){page=file.addPage([595.28,841.89]);y=790;draw("Pedido #"+o.commercial_order_number,43,y,14,serif,accent);y-=27;}
  function paragraph(value:unknown,x:number,width:number){
    for(const row of wrap(value,width)){
      if(y<54)nextPage();
      draw(row,x,y);
      y-=14;
    }
  }
  try {
    const response=await fetch("https://ohananatural.com/assets/ohana-logo-transparent.png",{signal:AbortSignal.timeout(3500)});
    if(!response.ok)throw Error("logo");
    const image=await file.embedPng(await response.arrayBuffer());
    page.drawImage(image,{x:43,y:763,width:125,height:125*image.height/image.width});
  } catch {draw("OHANA",43,772,25,serif);}
  draw("Pedido",257,777,31,serif,accent);
  draw("#"+o.commercial_order_number,411,782,12,bold);
  const date = new Intl.DateTimeFormat("es-GT",{timeZone:"America/Guatemala",dateStyle:"short"}).format(new Date(o.created_at));
  draw(date+" · "+(o.commercial_order_source||"Web"),411,764);
  divider(738);
  y=713;
  draw("Cliente",43,y,14,serif,accent);y-=19;
  paragraph([buyer.name,buyer.phone].filter(Boolean).join(" · "),43,500);
  y-=12;
  draw("Entrega",43,y,14,serif,accent);y-=19;
  paragraph([d.address||buyer.address,d.zone ? "Zona "+d.zone : "",d.municipality,d.department].filter(Boolean).join(" · "),43,500);
  if(buyer.web_delivery_date)paragraph("Fecha solicitada: "+buyer.web_delivery_date,43,500);
  if(d.instructions)paragraph("Indicaciones de entrega: "+d.instructions,43,500);
  y-=14;
  function rowHeading(){
    page.drawRectangle({x:43,y:y-8,width:509,height:24,color:cream});
    draw("Producto",50,y,10,bold);draw("Cant.",322,y,10,bold);draw("Precio",375,y,10,bold);draw("Importe",473,y,10,bold);y-=27;
  }
  if(y<135)nextPage();
  rowHeading();
  for(const item of doc.lines ?? []){
    const parts=wrap(item.description,264);
    const height=Math.max(27,parts.length*13+12);
    if(y-height<56){nextPage();rowHeading();}
    draw(item.quantity,323,y);
    draw(money(item.unit_price),375,y);
    draw(money(Number(item.quantity)*Number(item.unit_price)-Number(item.line_discount||0)),473,y);
    for(const part of parts){if(y<54){nextPage();rowHeading();}draw(part,50,y);y-=13;}
    y-=9;divider(y+4);y-=5;
  }
  if(y<160)nextPage();
  y-=10;
  draw("Forma de pago",43,y,13,serif,accent);
  draw(o.payment==="cash"?"Efectivo":o.payment==="transfer"?"Transferencia bancaria":dash,43,y-20);
  draw("Subtotal",325,y,10,bold);draw(money(o.subtotal),473,y);y-=17;
  if(Number(o.discount)>0){draw("Descuento",325,y);draw("- "+money(o.discount),473,y);y-=17;}
  draw("Envío",325,y);draw(o.web_shipping_pending?"Por confirmar":money(o.shipping),473,y);y-=19;
  draw(o.web_shipping_pending?"Importe sin envío":"Total del pedido",325,y,11,bold,accent);
  draw(money(o.web_shipping_pending?Number(o.subtotal)-Number(o.discount||0):o.total),473,y,11,bold,accent);
  y-=42;
  if(o.status==="cancelled"||o.status==="expired")paragraph(o.status==="cancelled"?"Pedido cancelado.":"Pedido vencido.",43,500);
  else paragraph("Gracias por elegir OHANA.",43,500);
  for(const sheet of file.getPages())sheet.drawText("ohananatural.com  ·  contacto@ohananatural.com",{x:43,y:28,size:9,font:regular,color:accent});
  return await file.save();
}