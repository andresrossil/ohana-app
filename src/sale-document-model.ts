type DocumentLine = Record<string, any>;
type DocumentData = Record<string, any>;

export function saleDocumentProductName(line: DocumentLine) {
  const storedName = String(line.description ?? "").split(" · ", 1)[0].trim();
  return line.current_product_name || storedName;
}

export function visibleSaleDocumentLines(lines: DocumentLine[]) {
  return lines
    .filter((line) => !line.price_reference?.preparation_gift)
    .map((line) => ({ line, product: saleDocumentProductName(line) }));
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
