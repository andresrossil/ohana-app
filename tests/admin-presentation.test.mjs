import assert from "node:assert/strict";
import { test } from "node:test";
import { adminDate, adminMoney, tabTarget } from "../src/admin-presentation.ts";

test("dates keep database calendar days and present timestamps in Guatemala", () => {
  assert.equal(adminDate("2026-12-01"), "01/12/2026");
  assert.equal(adminDate("2026-12-02T03:00:00Z"), "01/12/2026");
  assert.equal(adminDate("2026-12-02Tfoo"), "—");
  assert.equal(adminDate(null), "—");
});

test("money uses compact quetzales and keeps other currency formats", () => {
  assert.equal(adminMoney(665), "Q665.00");
  assert.equal(adminMoney(-621.72), "-Q621.72");
  assert.equal(adminMoney("1200.5"), "Q1,200.50");
  assert.equal(adminMoney("0.00123456", "GTQ", 8), "Q0.00123456");
  assert.equal(adminMoney(null), "Pendiente");
  assert.match(adminMoney(50, "USD"), /50[.,]00/);
});

test("shared tab keyboard navigation wraps and supports the first and last tabs", () => {
  assert.equal(tabTarget("ArrowLeft", 0, 3), 2);
  assert.equal(tabTarget("ArrowRight", 2, 3), 0);
  assert.equal(tabTarget("Home", 3, 5), 0);
  assert.equal(tabTarget("End", 0, 5), 4);
  assert.equal(tabTarget("Tab", 0, 3), undefined);
});
