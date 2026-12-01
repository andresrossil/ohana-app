export function purchaseProjection(currentCents: number, pendingCents: number, fundDeficitCents: number) {
  const projected = currentCents - pendingCents;
  const generalDeficit = Math.max(0, -projected);
  return { projected, generalDeficit, capital: Math.max(generalDeficit, fundDeficitCents) };
}

export function fundAmountTone(value: number, zeroIsPositive = false) {
  if (value < 0) return "negative";
  if (value > 0 || zeroIsPositive) return "positive";
  return "neutral";
}
