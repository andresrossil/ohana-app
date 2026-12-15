import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { MessageCircle } from "lucide-react";
import { AppButton } from "./AppIcon";
import { supabase } from "./client";
import { courierRead } from "./delivery-model";
import { salesWorklist } from "./commerce";
import { openSaleDocument } from "./SaleDocument";
import type { Row } from "./operations";
import { courierWhatsApp, deliveryMessage, deliveryMoney, deliveryTotals, settlementDelivery, type DeliveryEntry } from "./settlement-deliveries";

const printStyles = `
  @page { size: letter portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0 auto; max-width: 190mm; padding: 12px; color: #171717; font: 14px/1.35 system-ui, sans-serif; }
  header { display: flex; align-items: center; gap: 16px; margin-bottom: 12px; }
  h1 { margin: 0; font-size: 21px; }
  h2 { margin: 0; font-size: 15px; }
  p { margin: 3px 0; overflow-wrap: anywhere; white-space: pre-wrap; }
  .company-logo img { display: block; max-width: 130px; max-height: 56px; object-fit: contain; }
  article { break-inside: avoid; page-break-inside: avoid; border-top: 1px solid #777; padding: 8px 0; }
  .check { display: inline-block; border: 1px solid currentColor; width: 13px; height: 13px; vertical-align: middle; }
  footer { break-inside: avoid; border-top: 1px solid #777; padding-top: 8px; }
  button { margin: 12px 0; padding: 8px 12px; }
  @media print { body { max-width: none; padding: 0; } button { display: none; } }
`;

function PrintDeliveries({ entries, companyName, logo, date, print }: {
  entries: DeliveryEntry[]; companyName: string; logo: string; date: string; print: () => void;
}) {
  return <>
    <button type="button" onClick={print}>Imprimir / Guardar PDF</button>
    <header>
      {logo && <div className="company-logo"><img src={logo} alt={`Logo de ${companyName}`} /></div>}
      <div><h1>Entregas programadas</h1><p>{[companyName, date].filter(Boolean).join(" · ")}</p></div>
    </header>
    {entries.map((entry, index) => <article key={index}>
      <h2>{index + 1}. {entry.customer}</h2>
      <p>Teléfono: {entry.phone}</p>
      <p>Dirección: {entry.address}</p>
      {entry.instructions && <p>Indicaciones: {entry.instructions}</p>}
      <p><strong>Monto a cobrar: {deliveryMoney(entry.cents, entry.currency)}</strong></p>
      <p><span className="check" aria-hidden="true" /> Entrega realizada</p>
    </article>)}
    <footer><p>Total de entregas: {entries.length}</p><p><strong>Total a cobrar: {deliveryTotals(entries)}</strong></p></footer>
  </>;
}

async function printLogo(path?: string) {
  if (!path) return "";
  try {
    const url = path === "brand:ohana" ? import.meta.env.BASE_URL + "brand/ohana-logo.png"
      : (await supabase.storage.from("company-logos").createSignedUrl(path, 300)).data?.signedUrl;
    if (!url) return "";
    const response = await fetch(url);
    if (!response.ok) return "";
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

async function loadDeliveries(company: string, courier: string, draftId: string | undefined, selected: Row[]) {
  const pending: Row[] = await courierRead(company, "pending", { courier });
  const invoices = new Map(pending.map(invoice => [invoice.order_id, invoice]));
  const current = selected.map(invoice => {
    const fresh = invoices.get(invoice.order_id);
    if (!fresh || (fresh.reserved_id && fresh.reserved_id !== draftId)) {
      throw new Error("Una factura seleccionada ya no está disponible. Vuelve a abrir el borrador.");
    }
    return fresh;
  });
  const details = await Promise.all(current.map(invoice => courierRead(company, "order", { order: invoice.order_id })));
  const partnerIds = [...new Set([courier, ...details.map(detail => detail.order.customer_id).filter(Boolean)])];
  const addressIds = [...new Set(details.map(detail => detail.delivery?.address_id).filter(Boolean))];
  const [partners, addresses] = await Promise.all([
    supabase.from("business_partners").select("id,name,phone,phone_secondary,whatsapp,delivery_instructions")
      .eq("company_id", company).in("id", partnerIds),
    addressIds.length ? supabase.from("partner_addresses").select("id,partner_id,address,phone,instructions")
      .eq("company_id", company).in("id", addressIds) : { data: [], error: null },
  ]);
  if (partners.error || addresses.error) throw new Error("No se pudieron consultar los datos de entrega.");
  const byPartner = new Map(partners.data?.map(row => [row.id, row]));
  const byAddress = new Map(addresses.data?.map(row => [row.id, row]));
  return {
    entries: current.map((invoice, index) => {
      const detail = details[index];
      return settlementDelivery(invoice, detail, byPartner.get(detail.order.customer_id), byAddress.get(detail.delivery?.address_id));
    }),
    courier: byPartner.get(courier),
  };
}

export default function SettlementDeliveryActions({ company, brand, draft, selected, disabled }: {
  company: string; brand?: Row; draft: Row; selected: Row[]; disabled: boolean;
}) {
  const preparing = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function printLabels() {
    if (disabled || preparing.current || !selected.length || !draft.courier_id) return;
    setError("");
    const orderIds = [...new Set(selected.map(invoice => invoice.order_id))];
    const opened = openSaleDocument(
      () => Promise.all(orderIds.map(order => salesWorklist(company, "detail", { order }))),
      "labels",
    );
    if (!opened) setError("Permite las ventanas emergentes para abrir las etiquetas.");
  }

  async function open(format: "print" | "whatsapp") {
    if (preparing.current || !selected.length || !draft.courier_id) return;
    setError("");
    const preview = window.open("", "_blank");
    if (!preview) {
      setError("Permite las ventanas emergentes para abrir las entregas.");
      return;
    }
    preview.opener = null;
    const page = preview.document;
    page.documentElement.lang = "es";
    page.title = "Entregas programadas";
    const viewport = page.createElement("meta");
    viewport.name = "viewport";
    viewport.content = "width=device-width, initial-scale=1";
    const style = page.createElement("style");
    style.textContent = printStyles;
    page.head.append(viewport, style);
    const container = page.createElement("div");
    container.textContent = "Consultando entregas…";
    page.body.replaceChildren(container);
    preparing.current = true;
    setBusy(true);
    try {
      const [result, logo] = await Promise.all([
        loadDeliveries(company, draft.courier_id, draft.id, selected),
        format === "print" ? printLogo(brand?.logo_path) : "",
      ]);
      if (preview.closed) return;
      if (format === "whatsapp") {
        const phone = result.courier?.whatsapp?.trim() || result.courier?.phone?.trim() || result.courier?.phone_secondary?.trim() || "";
        preview.location.replace(courierWhatsApp(deliveryMessage(result.entries), phone, brand?.country ?? "GT"));
      } else {
        const root = createRoot(container);
        root.render(<PrintDeliveries entries={result.entries} companyName={brand?.name ?? ""} logo={logo}
          date={String(draft.settled_on ?? "").split("-").reverse().join("/")} print={() => preview.print()} />);
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "No se pudieron preparar las entregas. Intenta de nuevo.";
      setError(message);
      if (!preview.closed) container.textContent = message;
    } finally {
      preparing.current = false;
      setBusy(false);
    }
  }
  const blocked = disabled || busy || !selected.length || !draft.courier_id;
  return <div className="settlement-delivery-tools" aria-busy={busy}>
    <div>
      <AppButton type="button" className="secondary" iconKey="action.print" disabled={blocked} onClick={() => void open("print")}>Imprimir entregas</AppButton>
      <AppButton type="button" className="secondary" iconKey="action.print" disabled={blocked} onClick={printLabels}>Imprimir etiquetas</AppButton>
      <AppButton type="button" className="secondary" disabled={blocked} onClick={() => void open("whatsapp")}>
        <MessageCircle size={16} aria-hidden="true" /> Compartir por WhatsApp
      </AppButton>
    </div>
    {error && <small role="alert">{error}</small>}
  </div>;
}
