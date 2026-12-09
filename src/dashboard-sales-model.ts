export type SalesMonthRange = { from: string; to: string; report_currency: string };

export function salesProjection(invoiced: number, pending: number, previous: number) {
  const projected = (Math.round(invoiced * 100) + Math.round(pending * 100)) / 100;
  const compare = (current: number) => ({
    difference: (Math.round(current * 100) - Math.round(previous * 100)) / 100,
    percentage: previous === 0 ? null : (current / previous - 1) * 100,
  });
  return { projected, actual: compare(invoiced), forecast: compare(projected) };
}
