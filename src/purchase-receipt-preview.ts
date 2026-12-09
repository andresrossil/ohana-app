type FundProjection = {
  funds: { id: string; amount: number | string; deficit: number | string }[];
  issues: unknown[];
};

export function receiptFundWarning<T extends FundProjection>(projection: T, canApprove: boolean) {
  if (projection.issues.length) return { status: "invalid", projection };
  const deficits = Object.fromEntries(projection.funds
    .filter(fund => Number(fund.deficit) > 0)
    .map(fund => [fund.id, Number(fund.deficit)]));
  return Object.keys(deficits).length
    ? { status: "insufficient", projection, deficits, can_approve: canApprove }
    : null;
}
