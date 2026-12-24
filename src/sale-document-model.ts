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

export function saleDocumentContacts(brand: DocumentData = {}) {
  const entries = [
    ["whatsapp", brand.whatsapp],
    ["instagram", brand.social?.instagram],
    ["facebook", brand.social?.facebook],
    ["tiktok", brand.social?.tiktok],
    ["website", brand.social?.website],
  ] as const;
  return entries
    .filter(([, value]) => typeof value === "string" && value.trim())
    .map(([platform, value]) => ({ platform, value: value as string }));
}
