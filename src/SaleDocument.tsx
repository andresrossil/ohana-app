import { salesDocumentNumber } from "./sales-document-numbers";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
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
  saleDocumentLineSize,
  saleDocumentSchedule,
} from "./sale-document-model";
import { SaleDocumentContent } from "./SaleDocumentContent";
import styles from "./sale-document.css?inline";

export function saleDocumentLine(line: Row) {
  return { product: saleDocumentProductName(line), size: saleDocumentLineSize(line) || "-" };
}

function ShippingLabelContent({ data, logo }: { data: Row; logo: React.ReactNode }) {
  const { order } = data;
  const delivery = data.delivery ?? {};
  const customer = order.customer_snapshot ?? {};
  const deliveryKind = delivery.kind ?? (order.delivery === "pickup" ? "pickup" : "own");
  const address = [delivery.address || customer.address, deliveryZoneLabel(delivery.zone), delivery.department]
    .filter(Boolean).join(" · ");
  const amountToCollect = ["cancelled", "expired"].includes(order.status) || order.payment === "transfer"
    ? money(0, order.currency)
    : order.fulfillment_stage === "draft" ? "Pendiente de confirmación"
    : money(data.summary?.balance, order.currency);
  return <>
          <header className="shipping-label-header">
            <div className="document-brand">{logo}</div>
            <div className="shipping-label-guide"><span className="label-visually-hidden">Guía de envío</span><strong>{delivery.guide || "Sin guía"}</strong></div>
          </header>
          <dl className="shipping-label-fields">
            <div className="shipping-label-client"><dt className="label-visually-hidden">Cliente</dt><dd>{customer.name || "-"}</dd></div>
            <div className="shipping-label-phone"><dt className="label-visually-hidden">Teléfono</dt><dd>{data.labelPhone || customer.phone?.trim() || "-"}</dd></div>
            <div className="shipping-label-address"><dt className="label-visually-hidden">Dirección</dt><dd>{deliveryKind === "pickup" ? "Recoger pedido" : address || "-"}</dd></div>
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

function saleDocumentDetails(data: Row, format: "invoice" | "label", logoUrl = ""): {
  data: Row;
  format: "invoice" | "label";
  schedule: string;
  deliveryInstructions: string;
  customerWarning: string;
  logoUrl: string;
} {
  return {
    data, format, logoUrl,
    schedule: saleDocumentSchedule(data),
    deliveryInstructions: saleDocumentDeliveryInstructions(data),
    customerWarning: data.master_data_warning || "",
  };
}

async function currentDocumentBrand(company: string) {
  const [identity, settings] = await Promise.all([
    supabase.from("companies").select("name,logo_path").eq("id", company).single(),
    supabase.from("company_settings").select("details,appearance").eq("company_id", company).maybeSingle(),
  ]);
  if (identity.error || settings.error) throw new Error("No se pudieron consultar los datos vigentes de la empresa.");
  const details = settings.data?.details ?? {};
  const logoPath = details.document_logo_path || identity.data.logo_path;
  let logoUrl = "";
  if (logoPath === "brand:ohana") {
    logoUrl = import.meta.env.BASE_URL + "brand/ohana-logo.png";
  } else if (logoPath) {
    const { data, error } = await supabase.storage.from("company-logos").createSignedUrl(logoPath, 300);
    if (error || !data?.signedUrl) throw new Error("No se pudo cargar el logotipo vigente.");
    logoUrl = data.signedUrl;
  }
  if (logoUrl) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = logoUrl;
    await image.decode();
  }
  return {
    logoUrl,
    brand: { name: identity.data.name, primary: settings.data?.appearance?.primary, social: details.social },
  };
}

type DocumentDetails = ReturnType<typeof saleDocumentDetails>;

async function manualDocumentDetails(rows: Row[]): Promise<DocumentDetails[]> {
  const brands = new Map<string, ReturnType<typeof currentDocumentBrand>>();
  return Promise.all(rows.map(async data => {
    const company: string = data.order.company_id;
    let current = brands.get(company);
    if (!current) {
      current = currentDocumentBrand(company);
      brands.set(company, current);
    }
    const { brand, logoUrl } = await current;
    return saleDocumentDetails({ ...data, document_brand: brand }, "invoice", logoUrl);
  }));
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
  const encoding = doc.createElement("meta");
  encoding.setAttribute("charset", "UTF-8");
  doc.head.prepend(encoding);
  const title = format === "labels" ? "Etiquetas de envío" : format === "label" ? "Etiqueta de envío" : "Pedido";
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
  async function loadManualDocuments() {
    const result = typeof source === "function" ? await source() : source;
    return manualDocumentDetails(Array.isArray(result) ? result : [result]);
  }
  const loading = <p className="print-controls" role="status">Cargando documento.</p>;
  const failed = () => {
    if (!preview.closed) root.render(<p className="print-controls" role="alert">No se pudo cargar el documento con los datos vigentes. Cierra esta ventana y vuelve a intentarlo.</p>);
  };
  preview.addEventListener("pagehide", () => root.unmount(), { once: true });
  root.render(loading);
  if (format === "invoice") {
    void loadManualDocuments().then(invoices => {
      if (preview.closed) return;
      if (invoices.length !== 1) {
        doc.title = "Facturas";
        root.render(<InvoiceBatch invoices={invoices} refresh={loadManualDocuments} onPrint={() => preview.print()} />);
        return;
      }
      const [invoice] = invoices;
      const order = invoice.data.order;
      doc.title = `${order.fulfillment_stage === "draft" ? "Pedido" : "Factura"} · #${salesDocumentNumber(order)}`;
      root.render(<SaleDocument details={invoice} refresh={async () => (await loadManualDocuments())[0]} onPrint={() => preview.print()} />);
    }).catch(failed);
    return true;
  }
  const show = async (data: Row | Row[]) => {
    if (preview.closed) return;
    if (Array.isArray(data)) {
      const orders = await withCurrentLabelPhones(data);
      if (!preview.closed) root.render(<ShippingLabelBatch orders={orders} onPrint={() => preview.print()} />);
      return;
    }
    if (format === "labels") return;
    if (format === "label") [data] = await withCurrentLabelPhones([data]);
    const details = saleDocumentDetails(data, format);
    if (preview.closed) return;
    doc.title = `${title} · #${salesDocumentNumber(data.order)}`;
    root.render(<SaleDocument details={details} onPrint={() => preview.print()} />);
  };
  void (typeof source === "function" ? source() : Promise.resolve(source)).then(show).catch(failed);
  return true;
}

function InvoiceBatch({ invoices, refresh, onPrint }: {
  invoices: DocumentDetails[];
  refresh: () => Promise<DocumentDetails[]>;
  onPrint: () => void;
}) {
  const [documents, setDocuments] = useState(invoices);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState("");
  async function print() {
    setPrinting(true);
    setError("");
    try {
      const current = await refresh();
      flushSync(() => setDocuments(current));
      onPrint();
    } catch {
      setError("No se pudieron actualizar las facturas. Intenta nuevamente.");
    } finally {
      setPrinting(false);
    }
  }
  return <div className="invoice-batch">
    <div className="print-controls">
      <button type="button" disabled={printing || !documents.length} onClick={print}>
        <Printer size={16} aria-hidden="true" /> Imprimir / guardar PDF
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
    {documents.map((invoice, index) => <section className="invoice-batch-page" key={invoice.data.order.id ?? index}>
      <SaleDocument details={invoice} refresh={async () => (await refresh())[index]} />
    </section>)}
  </div>;
}

function SaleDocument({ details, onPrint, refresh }: {
  details: DocumentDetails;
  onPrint?: () => void;
  refresh?: () => Promise<DocumentDetails>;
}) {
  const [exportDetails, setExportDetails] = useState<{ base: DocumentDetails; current: DocumentDetails }>();
  const { data, format, schedule, deliveryInstructions, customerWarning, logoUrl } =
    exportDetails?.base === details ? exportDetails.current : details;
  const { order } = data;
  const brand = data.document_brand ?? order.customer_snapshot?._document_brand;
  const labelLogoPath = format === "label" ? brand?.logo_path : "";
  const [logo, setLogo] = useState("");
  const [loadingLogo, setLoadingLogo] = useState(!!labelLogoPath);
  const article = useRef<HTMLElement>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  useEffect(() => {
    if (!labelLogoPath) return;
    let active = true;
    void supabase.storage.from("company-logos").createSignedUrl(labelLogoPath, 300)
      .then(({ data: asset }) => {
        if (!active) return;
        if (asset?.signedUrl) setLogo(asset.signedUrl);
        else setLoadingLogo(false);
      }, () => { if (active) setLoadingLogo(false); });
    return () => { active = false; };
  }, [labelLogoPath]);

  const isLabel = format === "label";
  const documentLogo = logoUrl ? <img src={logoUrl} crossOrigin="anonymous" alt={brand?.name ?? "Logo de empresa"} /> : logo ? (
    <img src={logo} alt={brand?.name ?? "Logo de empresa"} onLoad={() => setLoadingLogo(false)}
      onError={() => { setLogo(""); setLoadingLogo(false); }} />
  ) : <p>{brand?.name ?? ""}</p>;

  async function exportDocument(action: "print" | "image") {
    if (exporting) return;
    setExporting(true);
    setExportError("");
    try {
      const current = refresh ? await refresh() : details;
      if (refresh) flushSync(() => setExportDetails({ base: details, current }));
      await article.current?.querySelector("img")?.decode();
      if (action === "print") {
        onPrint?.();
        return;
      }
      const documentNode = article.current;
      if (!documentNode) return;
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
      if (!blob) throw new Error("No se generó la imagen");
      const url = URL.createObjectURL(blob);
      const link = documentNode.ownerDocument.createElement("a");
      link.href = url;
      const currentOrder = current.data.order;
      link.download = `${isLabel ? "Etiqueta" : currentOrder.fulfillment_stage === "draft" ? "Pedido" : "Factura"}-${salesDocumentNumber(currentOrder, true)}.png`;
      documentNode.ownerDocument.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setExportError("No se pudo generar el documento. Intenta nuevamente.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <div className="print-controls">
        {onPrint && <button type="button" disabled={loadingLogo || exporting} onClick={() => void exportDocument("print")}><Printer size={16} aria-hidden="true" /> Imprimir / guardar PDF</button>}
        <button type="button" disabled={loadingLogo || exporting} onClick={() => void exportDocument("image")}>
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

  if (!orders.length) return <p className="print-controls" role="status">No hay pedidos confirmados pendientes de envío para esta fecha.</p>;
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
