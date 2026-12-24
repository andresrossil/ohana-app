import test from "node:test";
import assert from "node:assert/strict";
import {
  saleDocumentContacts,
  saleDocumentDeliveryDate,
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

test("the manual footer uses configured business contacts in order without storefront visibility", () => {
  assert.deepEqual(saleDocumentContacts({
    website: { url: " www.ohana.gt ", visible: false },
    instagram: { url: "@ohana.guate", visible: false },
    facebook: { url: "https://facebook.com/ohana" },
    whatsapp: { url: "+502 5999-5825", visible: false },
  }), [
    { platform: "whatsapp", value: "+502 5999-5825" },
    { platform: "instagram", value: "@ohana.guate" },
    { platform: "facebook", value: "https://facebook.com/ohana" },
    { platform: "website", value: "www.ohana.gt" },
  ]);
  assert.deepEqual(saleDocumentContacts({
    whatsapp: { url: " " },
    instagram: { url: "https://instagram.com" },
    website: { url: "javascript:alert(1)" },
  }), []);
  assert.deepEqual(saleDocumentContacts({
    whatsapp: { url: "https://wa.me/message/ABC123" },
    instagram: { url: "https://www.instagram.com/ohana.guate/" },
  }).map(contact => contact.platform), ["whatsapp", "instagram"]);
});

test("bare Instagram handles, all configured networks and future channels coexist", () => {
  const channels = {
    instagram: { url: "ohana.guate", visible: false },
    whatsapp: { url: "50255555555" },
    facebook: { url: "Ohana Guatemala" },
    tiktok: { url: "@ohana.gt" },
    website: { url: "www.ohana.gt" },
    pinterest: { url: "https://www.pinterest.com/ohana/" },
    threads: { url: "" },
    invalid: { url: "javascript:alert(1)" },
  };
  assert.deepEqual(saleDocumentContacts(channels).map(entry => entry.platform),
    ["whatsapp", "instagram", "facebook", "tiktok", "website", "pinterest"]);
  assert.deepEqual(saleDocumentContacts({ ...channels, instagram: { url: " " }, threads: { url: "@ohana" } })
    .map(entry => entry.platform), ["whatsapp", "facebook", "tiktok", "website", "pinterest", "threads"]);
  assert.deepEqual(saleDocumentContacts(null), []);
});

test("scheduled date is a calendar date and never falls back to the creation or delivery timestamp", () => {
  const order = { created_at: "2026-12-01T02:00:00Z", delivered_at: "2026-12-26T12:00:00Z" };
  for (const fulfillment_stage of ["draft", "invoiced"]) {
    const scheduled = { ...order, fulfillment_stage, customer_snapshot: { web_delivery_date: "2026-12-25" } };
    assert.equal(saleDocumentDeliveryDate(scheduled), "25/12/2026");
    assert.equal(saleDocumentDeliveryDate({ ...order, fulfillment_stage }), "Por confirmar");
  }
  assert.equal(saleDocumentDeliveryDate({ customer_snapshot: { web_delivery_date: "2026-02-30" } }), "Por confirmar");
});
