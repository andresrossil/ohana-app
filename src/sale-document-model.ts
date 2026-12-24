type DocumentLine = Record<string, any>;
type DocumentData = Record<string, any>;

const grams = new Intl.NumberFormat("es-GT", { maximumFractionDigits: 8 });
// Older descriptions may contain a damaged separator. Read the snapshot as stored.
export const saleDocumentLineSeparator = /\s+(?:·|\uFFFD|\u00C2·)\s+/;

export function saleDocumentProductName(line: DocumentLine) {
  const storedName = String(line.description ?? "").split(saleDocumentLineSeparator, 1)[0].trim();
  return storedName || line.current_product_name || "";
}

export function saleDocumentLineSize(line: DocumentLine) {
  const [, ...presentation] = String(line.description ?? "").split(saleDocumentLineSeparator);
  const attributes = Object.values(line.attributes ?? {}).filter((value): value is string => typeof value === "string");
  const weights = [line.weight_min, line.weight_max]
    .filter(value => value != null && String(value).trim() !== "")
    .map(Number)
    .filter(value => Number.isFinite(value) && value > 0);
  const weight = weights.length ? `${[...new Set(weights)].map(value => grams.format(value)).join("–")} g` : "";
  const parts = new Map<string, string>();
  for (const value of [...presentation, ...attributes, weight].map(value => value.trim()).filter(Boolean)) {
    const key = value.toLocaleLowerCase("es").replace(/\s/g, "").replace(/[–—]/g, "-");
    if (!parts.has(key)) parts.set(key, value);
  }
  return [...parts.values()].join(" · ");
}

function invoiceVariantName(line: DocumentLine) {
  const description = String(line.description ?? "");
  const separator = saleDocumentLineSeparator.exec(description);
  return separator ? description.slice(separator.index + separator[0].length).trim() : "";
}

export function visibleSaleDocumentLines(lines: DocumentLine[], format: "order" | "invoice" = "order") {
  return lines
    .filter((line) => !line.price_reference?.preparation_gift)
    .map((line) => ({
      line,
      product: saleDocumentProductName(line),
      size: format === "invoice" ? invoiceVariantName(line) : saleDocumentLineSize(line),
    }));
}

export function saleDocumentSchedule(data: DocumentData) {
  const { order, delivery = {} } = data;
  const pending = order?.status === "pending" && order?.fulfillment_stage === "draft";
  const value = pending
    ? delivery.current_delivery_schedule
    : delivery.tariff_snapshot?.delivery_schedule;
  return typeof value === "string" && value.trim() ? value : "";
}

export function saleDocumentDeliveryInstructions(data: DocumentData) {
  const { order = {}, commercial_info = {} } = data;
  const pending = order.status === "pending" && order.fulfillment_stage === "draft";
  const value = pending
    ? commercial_info.delivery_instructions
    : order.customer_snapshot?._commercial_delivery_instructions;
  return typeof value === "string" && value.trim() ? value : "";
}

export function saleDocumentDeliveryDate(order: DocumentData) {
  const value = order.customer_snapshot?.web_delivery_date;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "Por confirmar";
  const date = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return "Por confirmar";
  return value.split("-").reverse().join("/");
}

function contactUrl(value: string) {
  if (!value || /\s/.test(value)) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : "https://" + value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password &&
      /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

const contactOrder = ["whatsapp", "instagram", "facebook", "tiktok", "website"];

export function saleDocumentContacts(social: DocumentData | null = {}) {
  const channels = Object.entries(social ?? {});
  const rank = (platform: string) => contactOrder.includes(platform) ? contactOrder.indexOf(platform) : contactOrder.length;
  return channels.sort(([a], [b]) => rank(a) - rank(b)).flatMap(([platform, entry]) => {
    const configured = entry?.url;
    const value = typeof configured === "string" ? configured.trim() : "";
    const url = contactUrl(value);
    const host = url?.hostname.replace(/^www\./, "");
    const digits = value.replace(/\D/g, "");
    const valid = platform === "whatsapp"
      ? (/^\+?[\d ().-]+$/.test(value) && /^\d{8,15}$/.test(digits)) ||
        ((host === "wa.me" || host === "api.whatsapp.com" || host === "chat.whatsapp.com") && url?.pathname !== "/")
      : platform === "instagram"
        ? /^@?[a-z\d_.]{1,30}$/i.test(value) || (host === "instagram.com" && url?.pathname !== "/")
        : platform === "facebook"
          ? (host === "facebook.com" || host === "m.facebook.com" || host === "fb.com" || host === "fb.me") ||
            /^[\p{L}\p{N}][\p{L}\p{N} ._'’-]*$/u.test(value)
          : platform === "tiktok"
            ? /^@?[a-z\d_.]{1,24}$/i.test(value) || (host === "tiktok.com" || host === "vm.tiktok.com" || host === "vt.tiktok.com")
            : Boolean(url) || (platform !== "website" && /^@[\p{L}\p{N}_.-]+$/u.test(value));
    return valid ? [{ platform, value }] : [];
  });
}
