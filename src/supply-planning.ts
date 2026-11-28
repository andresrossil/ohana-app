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
