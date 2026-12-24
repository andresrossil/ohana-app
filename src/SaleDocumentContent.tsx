import type { ReactNode } from "react";
import { Clock3, CreditCard, Globe2, MapPin, MessageSquareText, Phone, Truck, UserRound } from "lucide-react";
import { commercialOrderNumber, commercialOrderSource, salesDocumentNumber } from "./sales-document-numbers";
import { deliveryZoneLabel } from "./delivery-address";
import { adminMoney as money } from "./admin-presentation";
import type { Row } from "./operations";
import { paymentMethods } from "./payment-methods";
import { roundMoney, saleDiscountAmount, saleLineTotals } from "./sale-form-model";
import { saleDocumentContacts, visibleSaleDocumentLines } from "./sale-document-model";

const documentDate = new Intl.DateTimeFormat("es-GT", {
  timeZone: "America/Guatemala",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const productOrder = new Intl.Collator("es-GT", { sensitivity: "base", numeric: true });

function DocumentContactIcon({ platform }: { platform: string }) {
  if (platform === "website") return <Globe2 aria-hidden="true" />;
  if (platform === "instagram") return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.8" r=".8" className="contact-icon-dot" /></svg>;
  if (platform === "facebook") return <svg viewBox="0 0 24 24" aria-hidden="true"><path className="contact-icon-fill" d="M13.4 21v-8h2.8l.4-3.2h-3.2V7.7c0-.9.3-1.5 1.6-1.5h1.7V3.3c-.3 0-1.3-.1-2.4-.1-2.4 0-4.1 1.5-4.1 4.2v2.4H7.5V13h2.7v8z" /></svg>;
  if (platform === "tiktok") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3v11.3a4.3 4.3 0 1 1-3.3-4.2M15 3c.5 2.8 2.2 4.7 5 5.2" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.4 11.8a8.4 8.4 0 0 1-12.5 7.3L3.5 20l1-4.1a8.4 8.4 0 1 1 15.9-4.1Z" /><path d="M9.1 8.4c.3-.4.6-.4.9-.4l.6 1.4-.5.7c.7 1.3 1.5 2 2.8 2.7l.7-.5 1.4.6c0 .3 0 .6-.4.9-.4.4-.9.6-1.5.4-2.2-.7-4-2.5-4.7-4.7-.2-.5 0-1.1.4-1.5Z" /></svg>;
}

function DocumentContactFooter({ brand }: { brand: Row }) {
  const contacts = saleDocumentContacts(brand);
  if (!contacts.length) return null;
  return <footer className="document-contact-footer" aria-label="Contacto de la empresa" style={{ color: brand.primary || "#735047" }}>
    <div className="document-contact-list">
      {contacts.map(({ platform, value }, index) => <span className="document-contact-item" key={platform}>
        {index > 0 && <span className="document-contact-separator" aria-hidden="true">·</span>}
        <DocumentContactIcon platform={platform} />
        <span>{value}</span>
      </span>)}
    </div>
  </footer>;
}

export function SaleDocumentContent({ data, schedule, deliveryInstructions, documentLogo }: {
  data: Row;
  schedule: string;
  deliveryInstructions: string;
  documentLogo: ReactNode;
}) {
  const { order } = data;
  const brand = data.document_brand ?? order.customer_snapshot?._document_brand;
  const delivery = data.delivery ?? {};
  const customer = order.customer_snapshot ?? {};
  const isDraft = order.fulfillment_stage === "draft";
  const documentLines = visibleSaleDocumentLines(data.lines ?? [], isDraft ? "order" : "invoice")
    .sort((a, b) => productOrder.compare(a.product, b.product) ||
      Number(a.line.unit_price) - Number(b.line.unit_price));
  const lines: Row[] = documentLines.map(({ line }) => line);
  const closed = order.status === "cancelled" || order.status === "expired";
  const currency = order.currency;
  const subtotal = roundMoney(lines.reduce((sum, line) => sum + saleLineTotals(line).gross, 0));
  const discount = saleDiscountAmount({ ...order, lines });
  const deliveryKind = delivery.kind ?? (order.delivery === "pickup" ? "pickup" : "own");
  const deliveryLabel = deliveryKind === "courier" ? "Mensajería" : deliveryKind === "own" ? "Entrega propia" : "Recoger pedido";
  const destination = delivery;
  const address = [destination.address || customer.address, deliveryZoneLabel(destination.zone), destination.department]
    .filter(Boolean).join(" · ");
  return <>
    <header className="document-heading">
      <div className="document-brand">{documentLogo}</div>
      <div className="document-title"><h1>{isDraft ? "Pedido" : "Factura"}</h1>
        {isDraft && !closed && <span className="document-state">Pendiente de confirmación</span>}
        {closed && <span className="document-state">{order.status === "cancelled" ? "Cancelado" : "Vencido"}</span>}
      </div>
      <div className="document-number">
        {isDraft
          ? <><strong>Pedido #{commercialOrderNumber(order, true)}</strong><br />Origen: {commercialOrderSource(order)}</>
          : <strong>#{salesDocumentNumber(order, true)}</strong>}
        <br />Fecha: {documentDate.format(new Date(order.created_at))}
      </div>
    </header>

    <div className="document-pair">
      <section className="document-card">
        <h2><UserRound aria-hidden="true" /> Cliente</h2>
        <p>{customer.name || "-"}</p>
        {customer.phone && <p><Phone aria-hidden="true" /> {customer.phone}</p>}
      </section>
      <section className="document-card">
        <h2><Truck aria-hidden="true" /> Entrega</h2>
        <p>{[deliveryLabel, delivery.courier_snapshot?.name].filter(Boolean).join(" · ")}</p>
        {deliveryKind !== "pickup" && address && <p><MapPin aria-hidden="true" /> {address}</p>}
        {schedule && <p className="document-delivery-schedule"><Clock3 aria-hidden="true" /><span><strong>Horario estimado:</strong> {schedule}</span></p>}
        {deliveryInstructions && <p className="document-delivery-instructions"><MessageSquareText aria-hidden="true" /><span><strong>Indicaciones de entrega:</strong> {deliveryInstructions}</span></p>}
      </section>
    </div>

    <table aria-label="Productos del pedido" className={discount > 0 ? "has-discounts" : undefined}>
      <thead><tr><th>Producto</th><th>Cant.</th><th>Precio</th>{discount > 0 && <th>Desc.</th>}<th>Importe</th></tr></thead>
      <tbody>
        {documentLines.map(({ line, product, size }) => {
          const amounts = saleLineTotals(line);
          return <tr key={line.id}>
            <td>{[product, size].filter(Boolean).join(" · ")}{isDraft && line.is_gift && <small>Regalo</small>}</td>
            <td>{line.quantity}</td>
            <td>{money(line.unit_price, currency)}</td>
            {discount > 0 && <td>{amounts.discount > 0 ? money(amounts.discount, currency) : "-"}</td>}
            <td>{money(amounts.gross, currency)}</td>
          </tr>;
        })}
      </tbody>
    </table>

    <div className="document-pair document-closing">
      <section className="document-card">
        <h2><CreditCard aria-hidden="true" /> Forma de pago</h2>
        <p>{paymentMethods.find((method) => method.value === order.payment)?.label ?? "-"}</p>
      </section>
      <dl className="document-totals">
        <div><dt>Subtotal</dt><dd>{money(subtotal, currency)}</dd></div>
        {discount > 0 && <div className="document-discount"><dt>Descuento total</dt><dd>- {money(discount, currency)}</dd></div>}
        {order.web_shipping_pending
          ? <div><dt>Envío</dt><dd>Por confirmar</dd></div>
          : Number(order.shipping) > 0 && <div><dt>Envío</dt><dd>{money(order.shipping, currency)}</dd></div>}
        <div className="document-total">
          <dt>{order.web_shipping_pending ? "Importe sin envío" : closed ? "Total del documento" : "Total a pagar"}</dt>
          <dd>{money(order.web_shipping_pending ? subtotal - discount : order.total, currency)}</dd>
        </div>
      </dl>
    </div>
    {closed ? (
      <p className="document-note">{order.status === "cancelled" ? "Pedido cancelado." : "Pedido vencido."}</p>
    ) : <p className="document-note">{isDraft ? "Este documento es un resumen de pedido pendiente de confirmación. Gracias por elegir OHANA." : "Gracias por elegir OHANA."}</p>}
    <DocumentContactFooter brand={brand ?? {}} />
  </>;
}
