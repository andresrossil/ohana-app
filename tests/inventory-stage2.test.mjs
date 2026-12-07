import assert from "node:assert/strict";
import { test } from "node:test";
import { inventoryProgress } from "../src/inventory-count-progress.ts";
import { formulaVersionGroups } from "../src/formula-catalog-groups.ts";

const material = { item_kind: "material", item_id: "m1" };
const variant = { item_kind: "variant", item_id: "m1" };
test("inventory coverage counts unique scoped articles, including an explicit zero", () => {
  const captures = [{ ...material, quantity: 0 }, { ...material, quantity: 5 },
    { ...variant, deleted_at: "2026-12-07" }, { ...material, item_id: "outside" }];
  assert.deepEqual(inventoryProgress([material, variant, material], captures),
    { total: 2, counted: 1, pending: 1, percent: 50 });
  assert.deepEqual(inventoryProgress([material, variant], [{ ...captures[0], deleted_at: "2026-12-07" }]),
    { total: 2, counted: 0, pending: 2, percent: 0 });
  assert.deepEqual(inventoryProgress([], captures), { total: 0, counted: 0, pending: 0, percent: 0 });
  assert.equal(inventoryProgress(Array.from({ length: 156 }, (_, i) => ({ ...material, item_id: "m" + (i+1) })), captures).percent, 0.6);
});

test("formula history stays within the real family and prioritizes the current version", () => {
  const old = { id: "old", family_id: "base", version: 2, state: "inactive" };
  const current = { id: "current", family_id: "base", version: 1, state: "current" };
  const variation = { id: "variation", family_id: "variation", version: 1, state: "current" };
  assert.deepEqual(formulaVersionGroups([old, current, variation]).map(group=>[group.primary.id, group.history.map(row=>row.id)]),
    [["current", ["old"]], ["variation", []]]);
});
