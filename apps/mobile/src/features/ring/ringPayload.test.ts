import { test } from "node:test";
import assert from "node:assert/strict";
import { ackForStart, isNotificationResponse, parseRingPayload, ringVerdict } from "./ringPayload.ts";

const data = { type: "ring-device", ringId: "r1", fromName: "Mae", sentAt: "1000", expiresAt: "121000", durationSec: "30" };

test("acha o payload direto, aninhado e em dataString JSON", () => {
  assert.equal(parseRingPayload(data)?.ringId, "r1");
  assert.equal(parseRingPayload({ notification: null, data })?.fromName, "Mae");
  assert.equal(parseRingPayload({ data: { dataString: JSON.stringify(data) } })?.ringId, "r1");
  assert.equal(parseRingPayload({ data: { body: JSON.stringify(data) } })?.durationSec, 30);
});

test("converte strings numericas e limita a duracao a 5-60 s", () => {
  const p = parseRingPayload(data)!;
  assert.equal(p.sentAt, 1000);
  assert.equal(p.expiresAt, 121000);
  assert.equal(parseRingPayload({ ...data, durationSec: "9999" })!.durationSec, 60);
  assert.equal(parseRingPayload({ ...data, durationSec: "1" })!.durationSec, 5);
  assert.equal(parseRingPayload({ ...data, durationSec: "abc" })!.durationSec, 30);
});

test("outros tipos de push e ringId vazio nao viram toque", () => {
  assert.equal(parseRingPayload({ type: "trip-resume" }), null);
  assert.equal(parseRingPayload({ type: "ring-device" }), null);
  assert.equal(parseRingPayload({ ...data, ringId: "  " }), null);
  assert.equal(parseRingPayload(null), null);
  assert.equal(parseRingPayload("ring-device"), null);
});

test("resposta a notificacao (toque/acao do usuario) nao e pedido de toque", () => {
  assert.equal(isNotificationResponse({ actionIdentifier: "expo.modules.notifications.actions.DEFAULT", notification: {} }), true);
  assert.equal(isNotificationResponse({ notification: null, data }), false);
});

test("veredito: toca, vencido e repetido", () => {
  const p = parseRingPayload(data)!;
  assert.equal(ringVerdict(p, 5_000, new Set()), "ring");
  assert.equal(ringVerdict(p, 121_000, new Set()), "ring");
  assert.equal(ringVerdict(p, 121_001, new Set()), "expired");
  assert.equal(ringVerdict(p, 5_000, new Set(["r1"])), "duplicate");
});

test("sem expiresAt: vale 2 min a partir de sentAt; sem nada: toca", () => {
  const p = parseRingPayload({ ...data, expiresAt: undefined })!;
  assert.equal(ringVerdict(p, 1000 + 120_000, new Set()), "ring");
  assert.equal(ringVerdict(p, 1000 + 120_001, new Set()), "expired");
  const bare = parseRingPayload({ type: "ring-device", ringId: "x" })!;
  assert.equal(ringVerdict(bare, 9e12, new Set()), "ring");
});

test("ack: busy conta como tocando; unsupported/failed = falhou", () => {
  assert.equal(ackForStart("playing"), "playing");
  assert.equal(ackForStart("busy"), "playing");
  assert.equal(ackForStart("silenced"), "silenced");
  assert.equal(ackForStart("failed"), "failed");
  assert.equal(ackForStart("unsupported"), "failed");
});
