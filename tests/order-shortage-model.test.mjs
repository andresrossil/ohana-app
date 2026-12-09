import test from "node:test";
import assert from "node:assert/strict";
import { suggestedProductionLots, uniqueShortageVariants } from "../src/order-shortage-model.ts";

test("suggested lots rounds up without rounding the input yield first", () => {
  for (const [shortage, yieldPerLot, expected] of [[2,5,1],[5,5,1],[7,5,2],[12,5,3],[0,5,0],[7,2.5,3]]) {
    assert.equal(suggestedProductionLots(shortage, yieldPerLot), expected);
  }
});

test("no positive yield stays unconfigured for a positive shortage", () => {
  for (const value of [null, undefined, 0, -1, "invalid"]) assert.equal(suggestedProductionLots(2, value), null);
  assert.equal(suggestedProductionLots(0, null), 0);
  assert.equal(suggestedProductionLots(-1, 0), 0);
});

test("duplicate result rows for one variant retain demand once and merge related order IDs", () => {
  const rows = uniqueShortageVariants([
    { variant_id: "same", demand: 7, shortage: 2, orders: [{id:"a",quantity:2},{id:"b",quantity:5}] },
    { variant_id: "same", demand: 7, shortage: 2, orders: [{id:"a",quantity:2}] },
    { variant_id: "other", demand: 4, shortage: 1, orders: [{id:"c",quantity:4}] },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].demand, 7);
  assert.deepEqual(rows[0].orders.map(order=>order.id), ["a","b"]);
  assert.equal(rows[1].variant_id, "other");
});
