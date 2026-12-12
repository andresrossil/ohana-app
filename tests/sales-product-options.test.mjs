import test from "node:test";
import assert from "node:assert/strict";
import { filterSalesProductOptions, salesProductOptionParts } from "../src/sales-product-options.ts";

const variants = [
  { id: "large-150", product_name: "JABÓN CUERPO TALLOW", label: "GRANDE", sku: "JCT-150", barcode: "750150", weight_min: 150, weight_max: 150 },
  { id: "large-140", product_name: "JABÓN CUERPO TALLOW", label: "GRANDE", sku: "JCT-140", weight_min: 140, weight_max: 140 },
  { id: "balm", product_name: "Bálsamo", attributes: { aroma: "Lavanda" }, sku: "BAL-1", weight_min: 4, weight_max: 6 },
];

test("sales selector option parts include product, variant and weight", () => {
  assert.deepEqual(salesProductOptionParts(variants[0]), {
    product: "JABÓN CUERPO TALLOW",
    variant: "GRANDE",
    weight: "150 g",
    label: "JABÓN CUERPO TALLOW · GRANDE · 150 g",
  });
  assert.equal(salesProductOptionParts(variants[2]).weight, "4–6 g");
});

test("sales selector search matches product, variant, SKU, barcode and attributes without accents", () => {
  assert.deepEqual(filterSalesProductOptions(variants, "jabon").map((row) => row.id), ["large-140", "large-150"]);
  assert.equal(filterSalesProductOptions(variants, "jct-150")[0].id, "large-150");
  assert.equal(filterSalesProductOptions(variants, "750150")[0].id, "large-150");
  assert.equal(filterSalesProductOptions(variants, "lavanda")[0].id, "balm");
  assert.deepEqual(filterSalesProductOptions(variants, "no existe"), []);
});
