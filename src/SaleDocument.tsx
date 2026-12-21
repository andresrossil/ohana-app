import { salesDocumentNumber } from "./sales-document-numbers";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Download, Printer } from "lucide-react";
import { supabase } from "./client";
import { deliveryZoneLabel } from "./delivery-address";
import { salesWorklist } from "./commerce";
import { adminMoney as money } from "./admin-presentation";
import type { Row } from "./operations";
import {
  saleDocumentDeliveryInstructions,
  saleDocumentProductName,
  saleDocumentSchedule,
} from "./sale-document-model";
import { SaleDocumentContent } from "./SaleDocumentContent";
import styles from "./sale-document.css?inline";

const grams = new Intl.NumberFormat("es-GT", { maximumFractionDigits: 8 });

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

const OHANA_COMPANY_ID = "a660e7dc-bdc5-4f7c-a9bb-02946ef3fe70";

export function supportsSharedOrderPDF(company: string | undefined, order: Row | undefined) {
  return company === OHANA_COMPANY_ID && Boolean(order?.commercial_order_number);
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
  }, "invoice", company);
}

export function openSaleDocument(source: Row | (() => Promise<Row | Row[]>), format: "invoice" | "order" | "label" | "labels" = "invoice", company?: string) {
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
  const isShippingLabel = format === "label" || format === "labels";
  const stylesheet = doc.createElement("style");
  stylesheet.textContent = styles + (isShippingLabel ? "@page { size: auto; margin: 0; }" : "");
  doc.head.append(viewport, stylesheet);
  const container = doc.createElement("div");
  if (isShippingLabel) container.className = "shipping-label-sheet";
  doc.body.replaceChildren(container);
  const root = createRoot(container);
  const show = async (data: Row | Row[]) => {
    if (preview.closed) return;
    if (Array.isArray(data)) {
      if (format === "order") throw new Error("Selecciona un solo pedido para descargar su PDF.");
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
    const order = data.order;
    const orderCompany = company ?? order?.company_id;
    const sharedPDF = supportsSharedOrderPDF(orderCompany, order);
    if (format === "order" || (format === "invoice" && order?.fulfillment_stage === "draft" && sharedPDF)) {
      if (!sharedPDF) throw new Error("El pedido no tiene un número comercial disponible.");
      const { data: auth, error } = await supabase.auth.getSession();
      if (error || !auth.session) throw new Error("Se requiere una sesión para consultar el pedido.");
      const pdf = await fetch("https://fkkmhdwgldddoylnxnnh.supabase.co/functions/v1/web-order-document", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + auth.session.access_token },
        body: JSON.stringify({ action: "pdf", number: order.commercial_order_number, company: orderCompany }),
      });
      if (!pdf.ok || !pdf.headers.get("Content-Type")?.startsWith("application/pdf")) {
        throw new Error("El PDF del pedido no está disponible.");
      }
      const blob = await pdf.blob();
      if (preview.closed) return;
      const documentUrl = URL.createObjectURL(blob);
      preview.addEventListener("pagehide", () => URL.revokeObjectURL(documentUrl), { once: true });
      doc.title = "Pedido #" + order.commercial_order_number;
      root.render(<>
        <div className="print-controls"><a href={documentUrl} download={`OHANA-${order.commercial_order_number}.pdf`}>Descargar pedido (PDF)</a></div>
        <iframe title={doc.title} src={documentUrl} style={{ width: "100%", height: "85vh", border: 0 }} />
      </>);
      return;
    }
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
    void show(source).catch(() => {
      if (!preview.closed) root.render(<p className="print-controls" role="alert">No se pudo cargar el documento. Cierra esta ventana y vuelve a intentarlo.</p>);
    });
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
          <SaleDocumentContent data={data} schedule={schedule} deliveryInstructions={deliveryInstructions} documentLogo={documentLogo} />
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
