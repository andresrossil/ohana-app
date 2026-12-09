import type { Row } from "./operations";

export function uniqueShortageVariants(rows: Row[]) {
  const unique = new Map<string, Row>();
  for (const row of rows) {
    const id = String(row.variant_id ?? "");
    if (!id) continue;
    const previous = unique.get(id);
    if (!previous) {
      unique.set(id, { ...row, orders: Array.isArray(row.orders) ? row.orders : [] });
      continue;
    }
    const orders = new Map<string, Row>();
    for (const order of [...(previous.orders ?? []), ...(Array.isArray(row.orders) ? row.orders : [])]) {
      const key = String(order.id ?? `${order.number}-${order.created_at}`);
      if (key) orders.set(key, order);
    }
    unique.set(id, { ...previous, orders: [...orders.values()] });
  }
  return [...unique.values()];
}

export function suggestedProductionLots(shortageAfterCuring: unknown, yieldPerLot: unknown): number | null {
  const shortage = Number(shortageAfterCuring);
  if (!Number.isFinite(shortage)) return null;
  if (shortage <= 0) return 0;
  const yieldValue = Number(yieldPerLot);
  if (!Number.isFinite(yieldValue) || yieldValue <= 0) return null;
  return Math.ceil(shortage / yieldValue);
}
