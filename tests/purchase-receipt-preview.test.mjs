import assert from "node:assert/strict";
import { test } from "node:test";
import { receiptFundWarning } from "../src/purchase-receipt-preview.ts";

test("a funded receipt needs no authorization", () => {
  assert.equal(receiptFundWarning({ issues: [], funds: [{ id: "a", amount: 400, deficit: 0 }] }, true), null);
});

test("an invalid classification takes priority over negative balances", () => {
  const projection = { issues: [{ reason: "Fondo inactivo" }], funds: [{ id: "a", amount: 400, deficit: 20 }] };
  assert.deepEqual(receiptFundWarning(projection, true), { status: "invalid", projection });
});

test("an insufficient receipt carries per-fund amounts and never infers permission from a deficit", () => {
  const projection = { issues: [], funds: [
    { id: "a", amount: 401, deficit: "401.00" },
    { id: "b", amount: 20, deficit: 10 },
    { id: "c", amount: 300, deficit: 0 },
  ] };
  for (const canApprove of [true, false]) {
    assert.deepEqual(receiptFundWarning(projection, canApprove), {
      status: "insufficient", projection, deficits: { a: 401, b: 10 }, can_approve: canApprove,
    });
  }
});
