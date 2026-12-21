import { commercialOrderNumber, commercialOrderSource, salesDocumentNumber } from "./sales-document-numbers";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Clock3, CreditCard, Download, Globe2, MapPin, MessageSquareText, Phone, Printer, Truck, UserRound } from "lucide-react";
import { supabase } from "./client";
import { deliveryZoneLabel } from "./delivery-address";
import { salesWorklist } from "./commerce";
import { adminMoney as money } from "./admin-presentation";
import type { Row } from "./operations";
import { paymentMethods } from "./payment-methods";
import { roundMoney, saleDiscountAmount, saleLineTotals } from "./sale-form-model";
import {
  saleDocumentContacts,
  saleDocumentDeliveryInstructions,
  saleDocumentProductName,
  saleDocumentSchedule,
  visibleSaleDocumentLines,
} from "./sale-document-model";
import styles from "./sale-document.css?inline";

const documentDate = new Intl.DateTimeFormat("es-GT", {
  timeZone: "America/Guatemala",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const grams = new Intl.NumberFormat("es-GT", { maximumFractionDigits: 8 });
const productOrder = new Intl.Collator("es-GT", { sensitivity: "base", numeric: true });

export function saleDocumentLine(line: Row) {
  const [, ...size] = String(line.description ?? "").split(" � ");
  const range = line.weight_min != null && line.weight_max != null
    ? `${grams.format(Number(line.weight_min))}-${grams.format(Number(line.weight_max))} g`
    : "";
  return { product: saleDocumentProductName(line), size: [size.join(" � "), range].filter(Boolean).join(" � ") || "-" };
}

function ShippingLabelContent({ data, logo }: { data: Row; logo: React.ReactNode }) {
  const { order } = data;
  const delivery = data.delivery ?? {};
  const customer = order.customer_snapshot ?? {};
  const deliveryKind = delivery.kind ?? (order.delivery === "pickup" ? "pickup" : "own");
  const address = [delivery.address || customer.address, deliveryZoneLabel(delivery.zone), delivery.department]
    .filter(Boolean).join(" � ");
  const amountToCollect = ["cancelled", "expired"].includes(order.status) || order.payment === "transfer"
    ? money(0, order.currency)
    : order.fulfillment_stage === "draft" ? "Pendiente de confirmaci�n"
    : money(data.summary?.balance, order.currency);
  return <>
          <header className="shipping-label-header">
            <div className="document-brand">{logo}</div>
            <div className="shipping-label-guide"><span className="label-visually-hidden">Gu�a de env�o</span><strong>{delivery.guide || "Sin gu�a"}</strong></div>
          </header>
          <dl className="shipping-label-fields">
            <div className="shipping-label-client"><dt className="label-visually-hidden">Cliente</dt><dd>{customer.name || "-"}</dd></div>
            <div className="shipping-label-phone"><dt className="label-visually-hidden">Tel�fono</dt><dd>{data.labelPhone || customer.phone?.trim() || "-"}</dd></div>
            <div className="shipping-label-address"><dt className="label-visually-hidden">Direcci�n</dt><dd>{deliveryKind === "pickup" ? "Recoger pedido" : address || "-"}</dd></div>
            <div className="shipping-label-amount"><dt>Monto a cobrar</dt><dd>{amountToCollect}</dd></div>
          </dl>
  </>;
}

async function withCurrentLabelPhones(orders: Row[]) {
  const phonesByCustomer = new Map<string, Promise<string>>();
  return Promise.all(orders.map(async (data) => {
    const { order } = data;
    if (!order.company_id || !order.customer_id) return data;

    const key = `${order.company_id}/${order.customer_id}`;
    let lookup = phonesByCustomer.get(key);
    if (!lookup) {
      lookup = (async () => {
        const { data: customer, error } = await supabase.from("business_partners")
          .select("phone,phone_secondary,whatsapp")
          .eq("company_id", order.company_id)
          .eq("id", order.customer_id)
          .maybeSingle();
        if (error || !customer) return "";
        return [customer.phone, customer.phone_secondary, customer.whatsapp]
          .map((phone) => phone?.trim()).find(Boolean) || "";
      })().catch(() => "");
      phonesByCustomer.set(key, lookup);
    }

    const phone = await lookup;
    return phone ? { ...data, labelPhone: phone } : data;
  }));
}

async function saleDocumentDetails(data: Row, format: "invoice" | "label"): Promise<{
  data: Row;
  format: "invoice" | "label";
  schedule: string;
  deliveryInstructions: string;
  customerWarning: string;
}> {
  const refreshed = data;
  const delivery = refreshed.delivery ?? {};
  const schedule = saleDocumentSchedule({ ...refreshed, delivery });
  const deliveryInstructions = saleDocumentDeliveryInstructions(refreshed);
  const customerWarning = refreshed.master_data_warning || "";
  return { data: { ...refreshed, delivery }, format, schedule, deliveryInstructions, customerWarning };
}

export function openInvoiceSelection(company: string, orderIds: string[]) {
  if (!orderIds.length) return false;
  return openSaleDocument(async () => {
    const invoices: Row[] = [];
    for (let offset = 0; offset < orderIds.length; offset += 8) {
      invoices.push(...await Promise.all(orderIds.slice(offset, offset + 8).map(order =>
        salesWorklist(company, "detail", { order }),
      )));
    }
    return invoices.length === 1 ? invoices[0] : invoices;
  });
}

export function openSaleDocument(source: Row | (() => Promise<Row | Row[]>), format: "invoice" | "label" | "labels" = "invoice") {
  const preview = window.open("", "_blank");
  if (!preview) return false;
  preview.opener = null;
  const doc = preview.document;
  doc.documentElement.lang = "es";
  const title = format === "labels" ? "Etiquetas de env�o" : format === "label" ? "Etiqueta de env�o" : "Pedido";
  doc.title = title;
  const viewport = doc.createElement("meta");
  viewport.name = "viewport";
  viewport.content = "width=device-width, initial-scale=1";
  const stylesheet = doc.createElement("style");
  stylesheet.textContent = styles + (format !== "invoice" ? "@page { size: auto; margin: 0; }" : "");
  doc.head.append(viewport, stylesheet);
  const container = doc.createElement("div");
  if (format !== "invoice") container.className = "shipping-label-sheet";
  doc.body.replaceChildren(container);
  const root = createRoot(container);
  const show = async (data: Row | Row[]) => {
    if (preview.closed) return;
    if (Array.isArray(data)) {
      if (format === "invoice") {
        const invoices = await Promise.all(data.map(invoice => saleDocumentDetails(invoice, "invoice")));
        if (!preview.closed) {
          doc.title = "Facturas";
          root.render(<InvoiceBatch invoices={invoices} onPrint={() => preview.print()} />);
        }
        return;
      }
      const orders = await withCurrentLabelPhones(data);
      if (!preview.closed) root.render(<ShippingLabelBatch orders={orders} onPrint={() => preview.print()} />);
      return;
    }
    if (format === "labels") return;
    if (format === "label") [data] = await withCurrentLabelPhones([data]);
    const details = await saleDocumentDetails(data, format);
    if (preview.closed) return;
    doc.title = `${title} � #${salesDocumentNumber(data.order)}`;
    root.render(<SaleDocument {...details} onPrint={() => preview.print()} />);
  };
  if (typeof source === "function") {
    root.render(<p className="print-controls" role="status">Cargando documento.</p>);
    void source().then(show).catch(() => {
      if (!preview.closed) root.render(<p className="print-controls" role="alert">No se pudo cargar el documento. Cierra esta ventana y vuelve a intentarlo.</p>);
    });
  } else {
    root.render(<p className="print-controls" role="status">Cargando documento.</p>);
    void show(source);
  }
  preview.addEventListener("pagehide", () => root.unmount(), { once: true });
  return true;
}

function InvoiceBatch({ invoices, onPrint }: {
  invoices: Awaited<ReturnType<typeof saleDocumentDetails>>[];
  onPrint: () => void;
}) {
  const [ready, setReady] = useState<Set<number>>(new Set());
  return <div className="invoice-batch">
    <div className="print-controls">
      <button type="button" disabled={ready.size !== invoices.length} onClick={onPrint}>
        <Printer size={16} aria-hidden="true" /> Imprimir / guardar PDF
      </button>
    </div>
    {invoices.map((invoice, index) => <section className="invoice-batch-page" key={invoice.data.order.id ?? index}>
      <SaleDocument {...invoice} onReady={() => {
        setReady(previous => previous.has(index) ? previous : new Set(previous).add(index));
      }} />
    </section>)}
  </div>;
}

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
        {index > 0 && <span className="document-contact-separator" aria-hidden="true">�</span>}
        <DocumentContactIcon platform={platform} />
        <span>{value}</span>
      </span>)}
    </div>
  </footer>;
}

function SaleDocument({ data, format, onPrint, schedule, deliveryInstructions, customerWarning, onReady }: {
  data: Row;
  schedule: string;
  deliveryInstructions: string;
  format: "invoice" | "label";
  onPrint?: () => void;
  onReady?: () => void;
  customerWarning: string;
}) {
  const { order } = data;
  const brand = data.document_brand ?? order.customer_snapshot?._document_brand;
  const delivery = data.delivery ?? {};
  const customer = order.customer_snapshot ?? {};
  const documentLines = visibleSaleDocumentLines(data.lines ?? [])
    .sort((a, b) => productOrder.compare(a.product, b.product) ||
      Number(a.line.unit_price) - Number(b.line.unit_price));
  const lines: Row[] = documentLines.map(({ line }) => line);
  const [logo, setLogo] = useState("");
  const [loadingLogo, setLoadingLogo] = useState(!!brand?.logo_path);
  const article = useRef<HTMLElement>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  useEffect(() => {
    if (!brand?.logo_path) return;
    let active = true;
    void supabase.storage.from("company-logos").createSignedUrl(brand.logo_path, 300)
      .then(({ data: asset }) => {
        if (!active) return;
        if (asset?.signedUrl) setLogo(asset.signedUrl);
        else setLoadingLogo(false);
      }, () => { if (active) setLoadingLogo(false); });
    return () => { active = false; };
  }, [brand?.logo_path]);

  useEffect(() => { if (!loadingLogo) onReady?.(); }, [loadingLogo, onReady]);

  const isDraft = order.fulfillment_stage === "draft";
  const closed = order.status === "cancelled" || order.status === "expired";
  const currency = order.currency;
  const subtotal = roundMoney(lines.reduce((sum, line) => sum + saleLineTotals(line).gross, 0));
  const discount = saleDiscountAmount({ ...order, lines });
  const deliveryKind = delivery.kind ?? (order.delivery === "pickup" ? "pickup" : "own");
  const deliveryLabel = deliveryKind === "courier" ? "Mensajer�a" : deliveryKind === "own" ? "Entrega propia" : "Recoger pedido";
  const destination = delivery;
  const address = [destination.address || customer.address, deliveryZoneLabel(destination.zone), destination.department]
    .filter(Boolean).join(" � ");
  const isLabel = format === "label";
  const documentLogo = logo ? (
    <img src={logo} alt={brand?.name ?? "Logo de empresa"} onLoad={() => setLoadingLogo(false)}
      onError={() => { setLogo(""); setLoadingLogo(false); }} />
  ) : <p>{brand?.name ?? ""}</p>;

  async function downloadImage() {
    const documentNode = article.current;
    if (!documentNode || exporting) return;
    setExporting(true);
    setExportError("");
    try {
      const { default: capture } = await import("html2canvas");
      const canvas = await capture(documentNode, {
        backgroundColor: "#ffffff",
        scale: 2,
        useCORS: true,
        logging: false,
      });
      if (isLabel) {
        const context = canvas.getContext("2d");
        if (context) {
          const image = context.getImageData(0, 0, canvas.width, canvas.height);
          for (let i = 0; i < image.data.length; i += 4) {
            const gray = 0.2126 * image.data[i] + 0.7152 * image.data[i + 1] + 0.0722 * image.data[i + 2];
            image.data[i] = image.data[i + 1] = image.data[i + 2] = gray;
          }
          context.putImageData(image, 0, 0);
        }
      }
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("No se gener� la imagen");
      const url = URL.createObjectURL(blob);
      const link = documentNode.ownerDocument.createElement("a");
      link.href = url;
      link.download = `${isLabel ? "Etiqueta" : isDraft ? "Pedido" : "Factura"}-${(salesDocumentNumber(order, true))}.png`;
      documentNode.ownerDocument.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setExportError("No se pudo guardar la imagen. Intenta nuevamente.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <div className="print-controls">
        {onPrint && <button type="button" disabled={loadingLogo || exporting} onClick={onPrint}><Printer size={16} aria-hidden="true" /> Imprimir / guardar PDF</button>}
        <button type="button" disabled={loadingLogo || exporting} onClick={downloadImage}>
          <Download size={16} aria-hidden="true" /> {exporting ? "Preparando imagen." : "Guardar imagen PNG"}
        </button>
        {customerWarning && <p role="status">{customerWarning}</p>}
        {exportError && <p role="alert">{exportError}</p>}
      </div>
      <article ref={article} className={isLabel ? "document shipping-label" : "document"}>
        {isLabel ? <>
          <ShippingLabelContent data={data} logo={documentLogo} />
        </> : <>
        <header className="document-heading">
          <div className="document-brand">{documentLogo}</div>
          <div className="document-title"><h1>{isDraft ? "Pedido" : "Factura"}</h1>
            {isDraft && !closed && <span className="document-state">Pendiente de confirmaci�n</span>}
            {closed && <span className="document-state">{order.status === "cancelled" ? "Cancelado" : "Vencido"}</span>}
          </div>
          <div className="document-number"><strong>Pedido #{commercialOrderNumber(order, true)}</strong>
            {!isDraft && order.invoice_number && <><br />Factura #{order.invoice_number}</>}
            <br />Origen: {commercialOrderSource(order)}<br />Fecha: {documentDate.format(new Date(order.created_at))}</div>
        </header>

        <div className="document-pair">
          <section className="document-card">
            <h2><UserRound aria-hidden="true" /> Cliente</h2>
            <p>{customer.name || "-"}</p>
            {customer.phone && <p><Phone aria-hidden="true" /> {customer.phone}</p>}
          </section>
          <section className="document-card">
            <h2><Truck aria-hidden="true" /> Entrega</h2>
            <p>{[deliveryLabel, delivery.courier_snapshot?.name].filter(Boolean).join(" � ")}</p>
            {deliveryKind !== "pickup" && address && <p><MapPin aria-hidden="true" /> {address}</p>}
            {schedule && <p className="document-delivery-schedule"><Clock3 aria-hidden="true" /><span><strong>Horario estimado:</strong> {schedule}</span></p>}
            {deliveryInstructions && <p className="document-delivery-instructions"><MessageSquareText aria-hidden="true" /><span><strong>Indicaciones de entrega:</strong> {deliveryInstructions}</span></p>}
          </section>
        </div>

        <table aria-label="Productos del pedido" className={discount > 0 ? "has-discounts" : undefined}>
          <thead><tr><th>Producto</th><th>Cant.</th><th>Precio</th>{discount > 0 && <th>Desc.</th>}<th>Importe</th></tr></thead>
          <tbody>
            {documentLines.map(({ line, product }) => {
              const amounts = saleLineTotals(line);
              return <tr key={line.id}>
                <td>{product}{line.is_gift && <small>Regalo</small>}</td>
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
        ) : <p className="document-note">{isDraft ? "Este documento es un resumen de pedido pendiente de confirmaci�n. Gracias por elegir OHANA." : "Gracias por elegir OHANA."}</p>}
        <DocumentContactFooter brand={brand ?? {}} />
        </>}
      </article>
    </>
  );
}

function ShippingLabelBatch({ orders, onPrint }: { orders: Row[]; onPrint: () => void }) {
  const brand = orders[0]?.document_brand;
  const [logo, setLogo] = useState("");
  const [ready, setReady] = useState(!brand?.logo_path);
  useEffect(() => {
    if (!brand?.logo_path) return;
    let active = true;
    void (async () => {
      try {
        const { data } = await supabase.storage.from("company-logos").createSignedUrl(brand.logo_path, 300);
        if (!data?.signedUrl) return;
        const image = new Image();
        image.src = data.signedUrl;
        await image.decode();
        if (active) setLogo(data.signedUrl);
      } finally {
        if (active) setReady(true);
      }
    })().catch(() => {});
    return () => { active = false; };
  }, [brand?.logo_path]);

  if (!orders.length) return <p className="print-controls" role="status">No hay pedidos confirmados pendientes de env�o para esta fecha.</p>;
  const rows = Array.from({ length: Math.ceil(orders.length / 2) }, (_, row) => orders.slice(row * 2, row * 2 + 2));
  return <>
    <div className="print-controls"><button type="button" onClick={onPrint} disabled={!ready}>
      <Printer size={16} aria-hidden="true" /> Imprimir / guardar PDF
    </button></div>
    {rows.map((pair) => <div className="shipping-label-row" key={pair[0].order.id}>
      {pair.map((data) => <article className="document shipping-label" key={data.order.id}>
        <ShippingLabelContent data={data} logo={logo ? <img src={logo} alt={brand?.name || "Logo de empresa"} /> : <p>{brand?.name || ""}</p>} />
      </article>)}
    </div>)}
  </>;
}
