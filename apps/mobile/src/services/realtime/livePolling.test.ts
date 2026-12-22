import { test } from "node:test";
import assert from "node:assert/strict";
import { LIVE_POLL, pollInterval } from "./livePolling.ts";

test("sem tempo real, o ritmo curto de sempre", () => {
  assert.equal(pollInterval(LIVE_POLL.familyMap, false), 20_000);
  assert.equal(pollInterval(LIVE_POLL.sosActive, false), 20_000);
  assert.equal(pollInterval(LIVE_POLL.sosIncoming, false), 30_000);
});

test("com tempo real, consulta so de reserva, e o SOS nunca passa de 1 min", () => {
  assert.equal(pollInterval(LIVE_POLL.familyMap, true), 120_000);
  for (const r of [LIVE_POLL.sosActive, LIVE_POLL.sosIncoming]) assert.ok(pollInterval(r, true) <= 60_000);
});
