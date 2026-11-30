import assert from "node:assert/strict";
import { test } from "node:test";
import { courierWhatsApp, deliveryMessage, deliveryTotals, settlementDelivery } from "../src/settlement-deliveries.ts";

const detail = {
  order: { customer_id: "customer", currency: "GTQ", customer_snapshot: { name: "Ana", phone: "11111111", address: "Predeterminada" } },
  delivery: { address_id: "office", address: "Oficina https://maps.example/ubicacion?x=1&y=2", zone: "10", department: "Guatemala" },
};
const customer = { phone: "22222222", delivery_instructions: "Avisar al llegar" };
const address = { id: "office", partner_id: "customer", address: "Cambio posterior", phone: "33333333", instructions: "Dejar en recepción" };

test("uses the invoice's saved address and only its matching address instructions", () => {
  const row = settlementDelivery({ expected_cash: 40.15 }, detail, customer, address);
  assert.equal(row.phone, "33333333");
  assert.equal(row.address, "Oficina https://maps.example/ubicacion?x=1&y=2 · Zona 10 · Guatemala");
  assert.equal(row.instructions, "Dejar en recepción");
  const primary = settlementDelivery({ expected_cash: 0 }, detail, customer, { ...address, id: "home" });
  assert.equal(primary.phone, "22222222");
  assert.equal(primary.instructions, "Avisar al llegar");
  assert.doesNotMatch(primary.address, /Predeterminada|Cambio posterior/);
});

test("takes the latest outstanding collection, including zero, partial and transfer", () => {
  const rows = [100, 40.15, 0].map(expected_cash => settlementDelivery({ expected_cash, collected: 20 }, detail));
  rows.push(settlementDelivery({ expected_cash: 100, payment_method: "transfer" }, detail));
  assert.deepEqual(rows.map(row => row.cents), [10000, 4015, 0, 0]);
  assert.equal(deliveryTotals(rows), "Q140.15");
  const message = deliveryMessage(rows);
  assert.match(message, /1\. \*Ana\*/);
  assert.match(message, /4\. \*Ana\*/);
  assert.match(message, /\nhttps:\/\/maps\.example\/ubicacion\?x=1&y=2\n/);
  assert.match(message, /Monto a cobrar: \*Q0\.00\*/);
  assert.match(message, /Total de entregas: 4\n\*Total a cobrar: Q140\.15\*/);
  assert.doesNotMatch(message, /Indicaciones|Productos|Costo/);
  assert.throws(() => settlementDelivery({}, detail), /monto a cobrar/);
});

test("opens the courier or recipient selector with the consolidated text intact", () => {
  const message = deliveryMessage([settlementDelivery({ expected_cash: 0 }, detail)]);
  for (const [phone, path] of [["5555-0123", "/50255550123"], ["+52 55 1234 5678", "/525512345678"], ["", "/"]]) {
    const url = new URL(courierWhatsApp(message, phone, "GT"));
    assert.equal(url.origin, "https://wa.me");
    assert.equal(url.pathname, path);
    assert.equal(url.searchParams.get("text"), message);
  }
});
