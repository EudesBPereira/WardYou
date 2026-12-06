import { test } from "node:test";
import assert from "node:assert/strict";
import { askSystemThenSettings, dialogWasShown, NO_DIALOG_MS } from "./permissionAsk.ts";

function clock(steps: number[]) {
  let i = 0;
  return () => steps[Math.min(i++, steps.length - 1)];
}

test("recusa instantanea = sistema nao mostrou dialogo: abre os Ajustes", async () => {
  let opened = 0;
  const res = await askSystemThenSettings(async () => ({ status: "denied" }), () => opened++, clock([0, 30]));
  assert.equal(res.status, "denied");
  assert.equal(opened, 1);
});

test("recusa depois do dialogo: respeita a pessoa, NAO abre os Ajustes", async () => {
  let opened = 0;
  await askSystemThenSettings(async () => ({ status: "denied" }), () => opened++, clock([0, 2500]));
  assert.equal(opened, 0);
});

test("concedido, rapido ou nao: nunca abre os Ajustes", async () => {
  let opened = 0;
  await askSystemThenSettings(async () => ({ status: "granted" }), () => opened++, clock([0, 5]));
  assert.equal(opened, 0);
});

test("limiar", () => {
  assert.equal(dialogWasShown(NO_DIALOG_MS - 1), false);
  assert.equal(dialogWasShown(NO_DIALOG_MS), true);
});
