import { test } from "node:test";
import assert from "node:assert/strict";
import { telUrl, mapsUrl, incomingAckState, sentRecipientCount } from "./sosCard.ts";

test("telUrl limpa mascara e recusa lixo", () => {
  assert.equal(telUrl("+55 (11) 91234-5678"), "tel:+5511912345678");
  assert.equal(telUrl("11912345678"), "tel:11912345678");
  assert.equal(telUrl(""), null);
  assert.equal(telUrl(null), null);
  assert.equal(telUrl("123"), null);
});

test("mapsUrl usa lat,lng", () => {
  assert.equal(mapsUrl(-23.5, -46.6), "https://www.google.com/maps/search/?api=1&query=-23.5,-46.6");
});

test("ack: ninguem, eu, outro", () => {
  assert.deepEqual(incomingAckState({ acknowledgedAt: null }, "me", false), { kind: "none" });
  assert.deepEqual(incomingAckState({ acknowledgedAt: "x", acknowledgedByUserId: "me" }, "me", false), { kind: "me" });
  assert.deepEqual(incomingAckState({ acknowledgedAt: null }, "me", true), { kind: "me" });
  assert.deepEqual(
    incomingAckState({ acknowledgedAt: "x", acknowledgedByUserId: "u2", acknowledgedByName: "Pedro" }, "me", false),
    { kind: "other", name: "Pedro" },
  );
  assert.deepEqual(incomingAckState({ acknowledgedAt: "x" }, "me", false), { kind: "other", name: null });
});

test("destinatarios: servidor manda, senao estima, senao null", () => {
  assert.equal(sentRecipientCount({ recipientCount: 3 }, 5), 3);
  assert.equal(sentRecipientCount({ recipientCount: 0 }, 5), 0);
  assert.equal(sentRecipientCount({}, 2), 2);
  assert.equal(sentRecipientCount(undefined, null), null);
});
