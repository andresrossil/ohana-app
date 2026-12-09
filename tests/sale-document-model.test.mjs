import test from "node:test";
import assert from "node:assert/strict";
import { saleDocumentProductName, visibleSaleDocumentLines } from "../src/sale-document-model.ts";

test("customer order lines show only the commercial product name and refresh pending master names", () => {
  assert.equal(saleDocumentProductName({ description: "JABÓN TALLOW · 75 g" }), "JABÓN TALLOW");
  assert.equal(saleDocumentProductName({ description: "JABÓN VIEJO · 75 g", current_product_name: "JABÓN ACTUAL" }), "JABÓN ACTUAL");
});

test("repeated descriptions remain separate order lines", () => {
  const rows = visibleSaleDocumentLines([
    { id: "one", description: "JABÓN TALLOW · 75 g", quantity: 2, unit_price: 60 },
    { id: "two", description: "JABÓN TALLOW · 80 g", quantity: 1, unit_price: 65 },
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(({ line, product }) => [line.id, product]), [
    ["one", "JABÓN TALLOW"],
    ["two", "JABÓN TALLOW"],
  ]);
});

test("preparation-only generated gifts stay outside the customer order document", () => {
  const rows = visibleSaleDocumentLines([
    { id: "sale", description: "JABÓN TALLOW · 75 g" },
    { id: "prep-gift", description: "Regalo", price_reference: { preparation_gift: true } },
  ]);
  assert.deepEqual(rows.map(({ line }) => line.id), ["sale"]);
});
