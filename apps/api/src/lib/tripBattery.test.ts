import { test } from "node:test";
import assert from "node:assert/strict";
import { clampReportSeconds, isLikelyDead, isLowBattery, nudgeStaleMs } from "./tripBattery.js";

const NOW = 1_800_000_000_000;
const ago = (min: number) => new Date(NOW - min * 60_000);

test("cutucada: sem intervalo informado continua 2 min; parado (5 min) espera 8,5 min", () => {
  assert.equal(nudgeStaleMs(undefined), 2 * 60_000);
  assert.equal(nudgeStaleMs(30), 2 * 60_000);
  assert.equal(nudgeStaleMs(300), 8.5 * 60_000);
});

test("intervalo informado fica entre 10 s e 30 min", () => {
  assert.equal(clampReportSeconds(1), 10);
  assert.equal(clampReportSeconds(99_999), 1800);
  assert.equal(clampReportSeconds(undefined), undefined);
});

test("bateria baixa: 15 % ou menos e fora da tomada", () => {
  assert.equal(isLowBattery(15, false), true);
  assert.equal(isLowBattery(16, false), false);
  assert.equal(isLowBattery(5, true), false);
  assert.equal(isLowBattery(null, false), false);
});

test("provavelmente sem bateria: ultimo envio com 10 % ou menos e silencio de dois ciclos", () => {
  const last = (BatteryLevel: number | null, min: number, IsCharging: boolean | null = false) => ({ BatteryLevel, IsCharging, ReceivedAt: ago(min) });
  assert.equal(isLikelyDead(last(8, 9), 300, NOW), false, "ainda dentro de 10 min");
  assert.equal(isLikelyDead(last(8, 13), 300, NOW), true);
  assert.equal(isLikelyDead(last(8, 11), 30, NOW), true, "andando: 10 min bastam");
  assert.equal(isLikelyDead(last(40, 60), 300, NOW), false, "bateria boa: e outra coisa");
  assert.equal(isLikelyDead(last(8, 60, true), 300, NOW), false, "carregando");
  assert.equal(isLikelyDead(last(null, 60), 300, NOW), false, "bateria nao compartilhada");
});
