import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import {
  sha256,
  hmacSha256,
  makeOfflineCode,
  checkOfflineCode,
  registerFailure,
  isLockedOut,
  OFFLINE_DURATIONS,
  OFFLINE_MAX_FAILS,
  OFFLINE_LOCKOUT_MS,
} from "./offlineCode.ts";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const KEY = "a3f1c2d4e5b60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00";
const T0 = Date.UTC(2026, 11, 22, 3, 0, 0);

test("sha256 matches node:crypto, including the padding edge lengths", () => {
  for (const len of [0, 1, 55, 56, 63, 64, 65, 200]) {
    const data = randomBytes(len);
    assert.equal(hex(sha256(new Uint8Array(data))), createHash("sha256").update(data).digest("hex"), `len=${len}`);
  }
});

test("hmacSha256 matches node:crypto, short and long keys", () => {
  for (const keyLen of [32, 64, 100]) {
    const key = randomBytes(keyLen);
    const msg = randomBytes(40);
    assert.equal(hex(hmacSha256(new Uint8Array(key), new Uint8Array(msg))), createHmac("sha256", key).update(msg).digest("hex"));
  }
});

test("a code made by the guardian is accepted by the child, with its duration", () => {
  for (const minutes of OFFLINE_DURATIONS) {
    const code = makeOfflineCode(KEY, minutes, T0)!;
    assert.match(code, /^[1-4]\d{7}$/);
    const r = checkOfflineCode(KEY, code, T0 + 60_000);
    assert.equal(r.ok, true);
    assert.equal(r.ok && r.minutes, minutes);
  }
});

test("clock drift of one window either way is tolerated; older codes expire", () => {
  const code = makeOfflineCode(KEY, 30, T0)!;
  assert.equal(checkOfflineCode(KEY, code, T0 + 10 * 60_000).ok, true, "next window");
  assert.equal(checkOfflineCode(KEY, code, T0 - 10 * 60_000).ok, true, "child clock behind");
  assert.equal(checkOfflineCode(KEY, code, T0 + 25 * 60_000).ok, false, "two windows later");
});

test("another child's key, a changed duration digit or a typo are refused", () => {
  const code = makeOfflineCode(KEY, 15, T0)!;
  const other = "00".repeat(32);
  assert.deepEqual(checkOfflineCode(other, code, T0), { ok: false, reason: "invalid" });
  const upgraded = "4" + code.slice(1); // child tries to turn 15 min into 120
  assert.equal(checkOfflineCode(KEY, upgraded, T0).ok, false);
  const typo = code.slice(0, 7) + ((Number(code[7]) + 1) % 10);
  assert.equal(checkOfflineCode(KEY, typo, T0).ok, false);
});

test("spaces and dashes typed by people are ignored; wrong shapes are a format error", () => {
  const code = makeOfflineCode(KEY, 60, T0)!;
  assert.equal(checkOfflineCode(KEY, `${code.slice(0, 4)} ${code.slice(4)}`, T0).ok, true);
  assert.equal(checkOfflineCode(KEY, `${code.slice(0, 4)}-${code.slice(4)}`, T0).ok, true);
  assert.deepEqual(checkOfflineCode(KEY, "1234", T0), { ok: false, reason: "format" });
  assert.deepEqual(checkOfflineCode(KEY, "51234567", T0), { ok: false, reason: "format" });
});

test("a malformed key never produces or accepts a code", () => {
  assert.equal(makeOfflineCode("abc", 15, T0), null);
  assert.equal(checkOfflineCode("abc", "11234567", T0).ok, false);
});

test("five wrong codes lock tries for 15 minutes, then counting starts over", () => {
  let s = { fails: 0, lockedUntil: 0 };
  for (let i = 1; i < OFFLINE_MAX_FAILS; i++) {
    s = registerFailure(s, T0);
    assert.equal(isLockedOut(s, T0), false, `after ${i}`);
  }
  s = registerFailure(s, T0);
  assert.equal(isLockedOut(s, T0), true);
  assert.equal(isLockedOut(s, T0 + OFFLINE_LOCKOUT_MS - 1), true);
  assert.equal(isLockedOut(s, T0 + OFFLINE_LOCKOUT_MS), false);
  s = registerFailure(s, T0 + OFFLINE_LOCKOUT_MS);
  assert.deepEqual(s, { fails: 1, lockedUntil: 0 });
});
