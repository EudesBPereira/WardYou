import { test } from "node:test";
import assert from "node:assert/strict";
import { isDoseLate, isForToday } from "./medLogic.ts";

const at = (h: number, m: number) => new Date(2026, 8, 14, h, m);

test("dia da semana: segunda = bit0, domingo = bit6, 0 = todo dia", () => {
  const monday = new Date(2026, 8, 14, 9);
  const sunday = new Date(2026, 8, 13, 9);
  assert.equal(isForToday(0b0000001, monday), true);
  assert.equal(isForToday(0b0000001, sunday), false);
  assert.equal(isForToday(0b1000000, sunday), true);
  assert.equal(isForToday(0, monday), true);
});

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

test("dose de antes do cadastro do remedio nao nasce atrasada", () => {
  assert.equal(isDoseLate("08:00", false, at(13, 30), at(13, 0).toISOString()), false);
  assert.equal(isDoseLate("13:05", false, at(13, 30), at(13, 0).toISOString()), true);
  assert.equal(isDoseLate("08:00", false, at(13, 30), "2020-01-01T00:00:00Z"), true);
});
