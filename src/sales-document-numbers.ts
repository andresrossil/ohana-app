type NumberedSale = {
  number?: string | number;
  commercial_order_number?: string | null;
  invoice_number?: string | null;
  fulfillment_stage?: string;
};

export function commercialOrderNumber(order: NumberedSale, padded = false) {
  const legacyNumber = String(order.number ?? "");
  return order.commercial_order_number || order.invoice_number
    || (padded ? legacyNumber.padStart(6, "0") : legacyNumber);
}

export function salesDocumentNumber(order: NumberedSale, padded = false) {
  return order.fulfillment_stage !== "draft" && order.invoice_number
    ? order.invoice_number
    : commercialOrderNumber(order, padded);
}

export function commercialOrderSource(order: { commercial_order_source?: string | null }) {
  return order.commercial_order_source === "Web" ? "Web" : "Sistema";
}
