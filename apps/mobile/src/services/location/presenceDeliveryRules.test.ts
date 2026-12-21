import test from "node:test";
import assert from "node:assert/strict";
import {
  batteryPercentFromLevel,
  describeLastOk,
  describePostStatus,
  fixAgeMs,
  isPostOk,
  minutesSince,
  shortEventId,
} from "./presenceDeliveryRules.ts";

test("shortEventId: 8 primeiros caracteres, '?' se nao for texto", () => {
  assert.equal(shortEventId("3f2a91c4-aaaa-bbbb"), "3f2a91c4");
  assert.equal(shortEventId("abc"), "abc");
  assert.equal(shortEventId(""), "?");
  assert.equal(shortEventId(undefined), "?");
  assert.equal(shortEventId(42), "?");
});

test("fixAgeMs: idade da posicao, nunca negativa, null sem carimbo", () => {
  assert.equal(fixAgeMs(1_000, 4_000), 3_000);
  assert.equal(fixAgeMs(5_000, 4_000), 0);
  assert.equal(fixAgeMs(undefined, 4_000), null);
  assert.equal(fixAgeMs(Number.NaN, 4_000), null);
});

test("batteryPercentFromLevel: 0..1 vira 0..100; -1/invalido vira null", () => {
  assert.equal(batteryPercentFromLevel(0.874), 87);
  assert.equal(batteryPercentFromLevel(1), 100);
  assert.equal(batteryPercentFromLevel(0), 0);
  assert.equal(batteryPercentFromLevel(-1), null);
  assert.equal(batteryPercentFromLevel(null), null);
  assert.equal(batteryPercentFromLevel("0.5"), null);
  assert.equal(batteryPercentFromLevel(1.7), 100);
});

test("isPostOk / describePostStatus", () => {
  assert.equal(isPostOk(200), true);
  assert.equal(isPostOk(204), true);
  assert.equal(isPostOk(0), false);
  assert.equal(isPostOk(401), false);
  assert.equal(describePostStatus(201), "ok (201)");
  assert.equal(describePostStatus(0), "sem resposta (rede/DNS/TLS)");
  assert.equal(describePostStatus(401), "401 (token recusado)");
  assert.equal(describePostStatus(503), "503 (erro do servidor)");
  assert.equal(describePostStatus(422), "recusado status=422");
});

test("minutesSince / describeLastOk", () => {
  assert.equal(minutesSince(null, 10_000), null);
  assert.equal(minutesSince(0, 12 * 60_000 + 59_000), 12);
  assert.equal(minutesSince(20 * 60_000, 10 * 60_000), 0);
  assert.equal(describeLastOk(null, 0), "nenhum envio aceito registrado ainda");
  assert.equal(describeLastOk(0, 15 * 60_000), "ultimo envio aceito ha 15 min");
});
