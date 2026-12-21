import test from "node:test";
import assert from "node:assert/strict";
import { localDayStartUtc } from "./localTime.js";

// Default zone America/Sao_Paulo (UTC-3).
test("localDayStartUtc: extra time granted last night does not count today", () => {
  const start = localDayStartUtc(new Date("2026-12-21T16:50:00Z")); // 13:50 local
  assert.equal(start.toISOString(), "2026-12-21T03:00:00.000Z");
  // 21:48 of the 20th: 00:48Z of the 21st, which a UTC "today" accepted.
  assert.ok(new Date("2026-12-21T00:48:34Z") < start);
});

test("localDayStartUtc: late evening still belongs to the same local day", () => {
  const start = localDayStartUtc(new Date("2026-12-21T01:30:00Z")); // 22:30 of the 20th
  assert.equal(start.toISOString(), "2026-12-20T03:00:00.000Z");
});
