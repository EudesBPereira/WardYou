import test from "node:test";
import assert from "node:assert/strict";
import { clockText, distanceText, hourText, streetLine, weekOrder } from "./regional.ts";

test("hora: 24 h fica como esta, 12 h com AM/PM e meia-noite = 12 AM", () => {
  assert.equal(clockText("22:05", false), "22:05");
  assert.equal(clockText("22:05", true), "10:05 PM");
  assert.equal(clockText("00:30", true), "12:30 AM");
  assert.equal(clockText("12:00", true), "12:00 PM");
  assert.equal(clockText("--", true), "--");
  assert.equal(hourText(0, true), "12 AM");
  assert.equal(hourText(7, false), "07");
});

test("distancia: metrico, americano e britanico", () => {
  assert.equal(distanceText(150, "metric", "en"), "150 m");
  assert.equal(distanceText(1200, "metric", "pt-BR"), "1,2 km");
  assert.equal(distanceText(20000, "metric", "en"), "20 km");
  assert.equal(distanceText(50, "us", "en-US"), "160 ft");
  assert.equal(distanceText(1200, "us", "en-US"), "0.7 mi");
  assert.equal(distanceText(150, "uk", "en-GB"), "150 m");
  assert.equal(distanceText(3219, "uk", "en-GB"), "2 mi");
});

test("endereco: a ordem do numero e a do pais", () => {
  assert.equal(streetLine("8th Avenue", "111", "111 8th Avenue, New York, NY"), "111 8th Avenue");
  assert.equal(streetLine("Hauptstraße", "5", "Hauptstraße 5, 10115 Berlin"), "Hauptstraße 5");
  assert.equal(streetLine("Rua Augusta", "100", "Rua Augusta, 100 - Consolação"), "Rua Augusta, 100");
  assert.equal(streetLine("Rua Augusta", "100", null), "Rua Augusta, 100");
  assert.equal(streetLine("Rua Augusta", null), "Rua Augusta");
  assert.equal(streetLine(null, null), "");
});

test("semana: a ordem muda, os 7 dias nao", () => {
  assert.deepEqual(weekOrder(1), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(weekOrder(0), [6, 0, 1, 2, 3, 4, 5]);
  assert.deepEqual(weekOrder(6), [5, 6, 0, 1, 2, 3, 4]);
});
