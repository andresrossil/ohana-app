import assert from "node:assert/strict";
import { test } from "node:test";
import { purchaseLineTotal, purchaseUnitPrice, savedPurchasePricePolicy } from "../src/purchase-line-model.ts";

test("a total edited in cents preserves unit-price precision on reload", () => {
  const price = purchaseUnitPrice("3", "10.00", "2.00");
  assert.equal(price, "4");
  const repeatingPrice = purchaseUnitPrice("7", "15.27", "1.18");
  assert.equal(purchaseLineTotal("7", repeatingPrice, "1.18"), 15.27);
  assert.equal(purchaseLineTotal("9", repeatingPrice, "1.18"), 19.97);
  assert.equal(purchaseLineTotal("7", repeatingPrice, "2.18"), 14.27);
});

test("presentation conversion keeps the same fixed discount and payable total", () => {
  const packCount = 3;
  const packSize = 12;
  const packPrice = purchaseUnitPrice(packCount, 10, 1);
  assert.equal(purchaseLineTotal(packCount, packPrice, 1), 10);
  assert.equal(purchaseLineTotal(packCount * packSize, Number(packPrice) / packSize, 1), 10);
});

test("missing inputs stay pending, while zero and rounded cents are valid", () => {
  assert.equal(purchaseLineTotal("3", "", "0"), null);
  assert.equal(purchaseLineTotal("3", "0", ""), 0);
  assert.equal(purchaseLineTotal("1", "1.005", "0"), 1.01);
  assert.equal(purchaseUnitPrice("0", "20", "0"), "");
  assert.equal(purchaseUnitPrice("3", "", "0"), "");
});

test("price-history updates are enabled by default and remain individually optional", () => {
  assert.deepEqual(savedPurchasePricePolicy({}), { price_policy: "update", exceptional_price: false, update_current_price: true });
  assert.deepEqual(savedPurchasePricePolicy({ exceptional_price: true }), { price_policy: "exceptional", exceptional_price: true, update_current_price: false });
  assert.deepEqual(savedPurchasePricePolicy({ price_policy: "keep", exceptional_price: true }), { price_policy: "keep", exceptional_price: true, update_current_price: false });
  assert.deepEqual(savedPurchasePricePolicy({ price_policy: "update", exceptional_price: true }), { price_policy: "update", exceptional_price: false, update_current_price: true });
  assert.deepEqual(savedPurchasePricePolicy({ exceptional_price: false }), { price_policy: "update", exceptional_price: false, update_current_price: true });
});
