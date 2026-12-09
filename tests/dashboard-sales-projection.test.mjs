import assert from "node:assert/strict";
import { test } from "node:test";
import { salesProjection } from "../src/dashboard-sales-model.ts";

test("pending orders contribute to forecast and leave actual sales unchanged", () => {
  const month = salesProjection(0, 1850, 3091.50);
  assert.equal(month.projected, 1850);
  assert.deepEqual(month.actual, { difference: -3091.50, percentage: -100 });
  assert.equal(month.forecast.difference, -1241.50);
  assert.equal(month.forecast.percentage.toFixed(2), "-40.16");
});

test("converting a pending order transfers its value without raising the forecast", () => {
  assert.equal(salesProjection(100.10, 33.20, 120).projected, 133.30);
  assert.equal(salesProjection(133.30, 0, 120).projected, 133.30);
  assert.equal(salesProjection(133.30, 0, 120).actual.difference, 13.30);
});

test("editing or removing pending orders changes the projection and supports zero change", () => {
  assert.equal(salesProjection(50, 60, 100).forecast.difference, 10);
  assert.deepEqual(salesProjection(50, 50, 100).forecast, { difference: 0, percentage: 0 });
  assert.equal(salesProjection(50, 0, 100).forecast.difference, -50);
});

test("an empty prior month preserves monetary change and omits percentages", () => {
  for (const [invoiced, pending] of [[0, 0], [25, 75]]) {
    const month = salesProjection(invoiced, pending, 0);
    assert.deepEqual(month.actual, { difference: invoiced, percentage: null });
    assert.deepEqual(month.forecast, { difference: invoiced + pending, percentage: null });
  }
});
