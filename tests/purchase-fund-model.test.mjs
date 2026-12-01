import assert from "node:assert/strict";
import { test } from "node:test";
import { fundAmountTone, purchaseProjection } from "../src/purchase-fund-model.ts";

test("known general shortfall is a lower bound when pending commitments do not have a fund", () => {
  assert.deepEqual(purchaseProjection(28_500, 106_600, 0), {
    projected: -78_100, generalDeficit: 78_100, capital: 78_100,
  });
});
test("individual deficits cannot be offset with another fund's surplus", () => {
  assert.equal(purchaseProjection(28_500, 106_600, 87_000).capital, 87_000);
  assert.equal(purchaseProjection(100_000, 3_000, 1_400).capital, 1_400);
});
test("positive, zero and negative balances have distinct semantic tones", () => {
  assert.equal(purchaseProjection(100, 80, 0).projected, 20);
  assert.equal(purchaseProjection(100, 100, 0).projected, 0);
  assert.equal(fundAmountTone(1), "positive");
  assert.equal(fundAmountTone(0), "neutral");
  assert.equal(fundAmountTone(0, true), "positive");
  assert.equal(fundAmountTone(-1), "negative");
});
