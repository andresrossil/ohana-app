import test from "node:test";
import assert from "node:assert/strict";
import {
  saleDocumentContacts,
  saleDocumentDeliveryInstructions,
  saleDocumentProductName,
  saleDocumentLineSize,
  saleDocumentSchedule,
  visibleSaleDocumentLines,
} from "../src/sale-document-model.ts";

test("customer order lines use the saved product name, with the current name only as fallback", () => {
  assert.equal(saleDocumentProductName({ description: "JABÓN TALLOW · 75 g" }), "JABÓN TALLOW");
  assert.equal(saleDocumentProductName({ description: "JABÓN VIEJO · 75 g", current_product_name: "JABÓN ACTUAL" }), "JABÓN VIEJO");
  assert.equal(saleDocumentProductName({ current_product_name: "JABÓN ACTUAL" }), "JABÓN ACTUAL");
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

test("saved presentation, attributes and weight survive independently of current catalog data", () => {
  assert.equal(saleDocumentLineSize({
    description: "Jabón de piña · Caja pequeña · 65-75 g",
    attributes: { presentación: "Caja pequeña", aroma: "Limón" },
    weight_min: "65", weight_max: 75,
  }), "Caja pequeña · 65-75 g · Limón");
  assert.equal(saleDocumentLineSize({
    description: "Bálsamo � Frasco de vidrio", weight_min: 30, weight_max: 30,
  }), "Frasco de vidrio · 30 g");
  assert.equal(saleDocumentProductName({ description: "Bálsamo Â· Frasco" }), "Bálsamo");
  assert.equal(saleDocumentLineSize({ description: "Aceite · Frasco de 60 ml" }), "Frasco de 60 ml");
  assert.equal(saleDocumentLineSize({ description: "Aceite" }), "");
});

test("preparation-only generated gifts stay outside the customer order document", () => {
  const rows = visibleSaleDocumentLines([
    { id: "sale", description: "JABÓN TALLOW · 75 g" },
    { id: "prep-gift", description: "Regalo", price_reference: { preparation_gift: true } },
  ]);
  assert.deepEqual(rows.map(({ line }) => line.id), ["sale"]);
});

test("invoices use the saved variant name without adding attributes or weight ranges", () => {
  const rows = visibleSaleDocumentLines([
    { description: "BUG BALM · 4 OZ", attributes: { aroma: "Limón", ingrediente: "Neem" }, weight_min: 100, weight_max: 120 },
    { description: "LIP BALM \uFFFD 5 G", attributes: { aroma: "Menta" } },
    { description: "TALLOW PIEL SENSIBLE \u00C2· 4 OZ · SIN PERFUME" },
    { description: "JABÓN", attributes: { aroma: "Lavanda" }, weight_min: 70, weight_max: 80 },
  ], "invoice");
  assert.deepEqual(rows.map(({ product, size }) => [product, size]), [
    ["BUG BALM", "4 OZ"],
    ["LIP BALM", "5 G"],
    ["TALLOW PIEL SENSIBLE", "4 OZ · SIN PERFUME"],
    ["JABÓN", ""],
  ]);
});

test("pending documents use the current schedule for the selected destination", () => {
  assert.equal(saleDocumentSchedule({
    order: { status: "pending", fulfillment_stage: "draft" },
    delivery: { current_delivery_schedule: "11 am - 3 pm", tariff_snapshot: { delivery_schedule: "Horario viejo" } },
  }), "11 am - 3 pm");
});

test("confirmed invoices keep their saved delivery schedule and instructions", () => {
  const invoice = {
    order: {
      status: "pending",
      fulfillment_stage: "invoiced",
      customer_snapshot: { _commercial_delivery_instructions: "Llamar antes de llegar." },
    },
    delivery: { tariff_snapshot: { delivery_schedule: "Lunes a viernes, 9:00 a 17:00" } },
    commercial_info: { delivery_instructions: "Dato vigente posterior" },
  };
  assert.equal(saleDocumentSchedule(invoice), "Lunes a viernes, 9:00 a 17:00");
  assert.equal(saleDocumentDeliveryInstructions(invoice), "Llamar antes de llegar.");
});

test("contact values stay as entered and blank platforms do not create entries", () => {
  assert.deepEqual(saleDocumentContacts({
    whatsapp: "+502 5999-5825",
    social: { instagram: "@ohana.guate", facebook: "", tiktok: "@ohana.guate", website: "www.ohana.gt" },
  }), [
    { platform: "whatsapp", value: "+502 5999-5825" },
    { platform: "instagram", value: "@ohana.guate" },
    { platform: "tiktok", value: "@ohana.guate" },
    { platform: "website", value: "www.ohana.gt" },
  ]);
  assert.deepEqual(saleDocumentContacts({ whatsapp: " ", social: {} }), []);
});
