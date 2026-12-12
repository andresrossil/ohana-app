type Numeric = string | number | null | undefined;
type PurchaseLineInput = Record<string, unknown>;

export function purchaseClipboardMatrix(text: string) {
  return text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").map(row => row.split("\t"));
}

export function normalizePurchaseNumber(value: string) {
  const text = value.trim().replace(/[^\d.,+\-]/g, "");
  if (!text) return "";
  const comma = text.lastIndexOf(","), dot = text.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) return comma > dot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  if (comma >= 0) return text.length - comma - 1 <= 2 ? text.replace(",", ".") : text.replace(/,/g, "");
  return text;
}

export function purchaseLineIsEmpty(line: PurchaseLineInput) {
  return [line.material, line._material_text, line._presentation_text, line._unit_text, line.presentation, line.unit, line.quantity, line.unit_price, line.discount, line.notes]
    .every(value => value == null || String(value).trim() === "");
}

export function purchaseLineIncomplete(line: PurchaseLineInput) {
  if (purchaseLineIsEmpty(line)) return false;
  const quantity = Number(line.quantity), priceText = String(line.unit_price ?? "").trim(), price = Number(priceText), discountText = String(line.discount ?? "").trim();
  const discount = discountText ? Number(discountText) : 0;
  return !line.material || !!line._material_text || !!line._presentation_text || !!line._unit_text || !line.unit || !(quantity > 0) || !priceText || !Number.isFinite(price) || price < 0 || !Number.isFinite(discount) || discount < 0 || discount > quantity * price;
}

function number(value: Numeric) {
  return value == null || String(value).trim() === "" ? NaN : Number(value);
}

export function purchaseLineTotal(quantity: Numeric, price: Numeric, discount: Numeric = 0) {
  const amount = number(quantity) * number(price) - Number(discount || 0);
  if (!Number.isFinite(amount)) return null;
  const cents = (Math.abs(amount) + Number.EPSILON * Math.abs(amount)) * 100;
  return Math.sign(amount) * Math.round(cents) / 100;
}

export function purchaseUnitPrice(quantity: Numeric, total: Numeric, discount: Numeric = 0) {
  const count = number(quantity);
  const price = (number(total) + Number(discount || 0)) / count;
  return count > 0 && Number.isFinite(price) ? String(price) : "";
}

type StoredPricePolicy = { price_policy?: string; exceptional_price?: boolean; update_current_price?: boolean };

export function purchasePricePolicy(line: StoredPricePolicy) {
  if (line.price_policy === "update" || line.price_policy === "exceptional" || line.price_policy === "keep") return line.price_policy;
  if (line.exceptional_price === false) return "update";
  if (line.exceptional_price === true) return "exceptional";
  return "update";
}

export function savedPurchasePricePolicy(line: StoredPricePolicy) {
  const price_policy = purchasePricePolicy(line);
  return { price_policy, exceptional_price: price_policy !== "update", update_current_price: price_policy === "update" };
}
