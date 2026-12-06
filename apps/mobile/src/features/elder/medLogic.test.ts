import { test } from "node:test";
import assert from "node:assert/strict";
import { isDoseLate } from "./medLogic.ts";

const at = (h: number, m: number) => new Date(2026, 8, 14, h, m);

test("dentro da tolerancia ainda nao e atrasada", () => {
  assert.equal(isDoseLate("08:00", false, at(8, 14)), false);
});

test("passada a tolerancia e atrasada", () => {
  assert.equal(isDoseLate("08:00", false, at(8, 15)), true);
  assert.equal(isDoseLate("08:00", false, at(13, 0)), true);
});

test("dose tomada nunca e atrasada", () => {
  assert.equal(isDoseLate("08:00", true, at(23, 0)), false);
});

test("horario futuro nao e atrasado; horario invalido tambem nao", () => {
  assert.equal(isDoseLate("21:00", false, at(8, 0)), false);
  assert.equal(isDoseLate("abc", false, at(8, 0)), false);
});
