export function supplyTarget(available: number, minimum: number | null, maximum: number | null, eligible = true) {
  const invalid = minimum != null && maximum != null && maximum < minimum;
  const target = minimum == null || invalid ? 0 : maximum == null ? minimum : (minimum + maximum) / 2;
  const triggered = minimum != null && available <= minimum;
  return { target, triggered, invalid, missingMinimum: minimum == null && maximum != null,
    suggested: eligible && triggered && !invalid ? Math.max(0, target - available) : 0 };
}

export function comparableDifference(value: number | null, base: number | null, currency: string, baseCurrency: string) {
  return value != null && base != null && base > 0 && currency === baseCurrency ? (value / base - 1) * 100 : null;
}

export function offerValue(value: unknown) {
  return value != null && value !== "" && Number.isFinite(Number(value)) && Number(value) >= 0;
}

export function estimatedPurchaseAmount(suggested: unknown, unitCost: unknown) {
  const quantity = Number(suggested), price = Number(unitCost);
  return Number.isFinite(quantity) && quantity >= 0 && offerValue(unitCost) ? quantity * price : null;
}

export function summarizeCurrencyAmounts<T extends { currency?: string | null; amount?: number | null }>(items: T[]) {
  const totals = new Map<string, { total: number; priced: number; pending: number }>();
  for (const item of items) {
    const currency = item.currency || "";
    const summary = totals.get(currency) ?? { total: 0, priced: 0, pending: 0 };
    if (item.amount == null || !Number.isFinite(Number(item.amount))) summary.pending++;
    else { summary.total += Number(item.amount); summary.priced++; }
    totals.set(currency, summary);
  }
  return [...totals].map(([currency, summary]) => ({ currency, ...summary }));
}

export function supplierQuoteMessage(items: Array<{
  name: string; packageCount?: unknown; packageQuantity?: unknown; packageUnit?: string;
  totalQuantity?: unknown; totalUnit?: string; note?: string;
}>) {
  const lines = items.map(item => {
    const count = Number(item.packageCount), packageQuantity = Number(item.packageQuantity);
    const totalQuantity = Number(item.totalQuantity);
    const hasPack = Number.isFinite(count) && count > 0 && Number.isFinite(packageQuantity) && packageQuantity > 0 && item.packageUnit;
    const description = hasPack
      ? `${count} ${count === 1 ? "presentación" : "presentaciones"} de ${packageQuantity} ${item.packageUnit}`
      : Number.isFinite(totalQuantity) && totalQuantity > 0 && item.totalUnit
        ? `${totalQuantity} ${item.totalUnit}` : "presentación por definir";
    return `• ${item.name} — ${description}.${item.note?.trim() ? `\nNota: ${item.note}` : ""}`;
  });
  return ["Buenos días, quisiera solicitar una cotización de los siguientes materiales:", "", lines.join("\n\n"), "",
    "¿Podrían confirmarme disponibilidad y precios?", "", "Muchas gracias."].join("\n");
}
