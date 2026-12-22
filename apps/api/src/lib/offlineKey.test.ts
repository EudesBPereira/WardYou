import { test } from "node:test";
import assert from "node:assert/strict";
import { offlineKeyFor } from "./offlineKey.js";

const SECRET = "ci-only-secret-ci-only-secret-1234";
const A = "df07cce2-46c7-4350-99cb-d3742a83ff69";
const B = "add42d37-30d9-4af3-94d2-5f287759c1e8";

test("one stable 32-byte hex key per child", () => {
  const k = offlineKeyFor(SECRET, A);
  assert.match(k, /^[0-9a-f]{64}$/);
  assert.equal(offlineKeyFor(SECRET, A), k);
  assert.equal(offlineKeyFor(SECRET, A.toUpperCase()), k, "same child whatever the id case");
});

test("different children and different secrets never share a key", () => {
  assert.notEqual(offlineKeyFor(SECRET, A), offlineKeyFor(SECRET, B));
  assert.notEqual(offlineKeyFor(SECRET, A), offlineKeyFor(SECRET + "x", A));
});
