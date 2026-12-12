type Numeric = string | number | null | undefined;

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
