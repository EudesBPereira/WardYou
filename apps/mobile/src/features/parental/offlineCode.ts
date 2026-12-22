/**
 * Offline release code: the guardian frees the child's phone for a while with
 * no internet on the child's side, or with the WardYou servers down.
 *
 * Both phones already hold the same per-child key (fetched while online, see
 * offlineUnlock.ts). The guardian's app turns "free for N minutes, now" into an
 * 8-digit code; the child's app recomputes it with its own copy of the key.
 * Nothing goes over the network, so it works by phone call or text message.
 *
 * Format: 1 digit for the duration (1..4 -> OFFLINE_DURATIONS) + 7 digits of
 * HMAC-SHA256(key, "wardyou-offline:v1:<window>:<digit>"), where <window> is a
 * 10-minute slot of the clock. The child accepts the previous, current and
 * next slot (clocks drift), so a code lives 10 to 20 minutes. Replay and
 * guessing are handled by the caller (one use per code, lockout after 5
 * misses): 10^7 codes at 5 tries per 15 min is out of reach.
 *
 * Pure (no React Native imports) so node:test can check it against
 * node:crypto. SHA-256 is implemented here because expo-crypto has no HMAC.
 */

export const OFFLINE_DURATIONS = [15, 30, 60, 120] as const;
export type OfflineDuration = (typeof OFFLINE_DURATIONS)[number];
export const OFFLINE_WINDOW_SECONDS = 600;

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256(data: Uint8Array): Uint8Array {
  const bitLen = data.length * 8;
  const padded = new Uint8Array((((data.length + 9 + 63) >> 6) << 6));
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(padded.length - 4, bitLen >>> 0);

  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, h[i]);
  return out;
}

export function hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
  let k = key.length > 64 ? sha256(key) : key;
  const block = new Uint8Array(64);
  block.set(k);
  k = block;
  const inner = new Uint8Array(64 + message.length);
  const outer = new Uint8Array(64 + 32);
  for (let i = 0; i < 64; i++) {
    inner[i] = k[i] ^ 0x36;
    outer[i] = k[i] ^ 0x5c;
  }
  inner.set(message, 64);
  outer.set(sha256(inner), 64);
  return sha256(outer);
}

function utf8(s: string): Uint8Array {
  // ASCII only in practice (the message below); TextEncoder is not guaranteed on every RN engine.
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function offlineWindow(nowMs: number): number {
  return Math.floor(nowMs / 1000 / OFFLINE_WINDOW_SECONDS);
}

function codeFor(key: Uint8Array, window: number, digit: number): string {
  const mac = hmacSha256(key, utf8(`wardyou-offline:v1:${window}:${digit}`));
  const n = ((mac[0] & 0x7f) << 24) | (mac[1] << 16) | (mac[2] << 8) | mac[3];
  return `${digit}${String(n % 10_000_000).padStart(7, "0")}`;
}

/** The code the guardian reads out. Null when the key is malformed. */
export function makeOfflineCode(keyHex: string, minutes: OfflineDuration, nowMs: number): string | null {
  const key = hexToBytes(keyHex);
  const idx = OFFLINE_DURATIONS.indexOf(minutes);
  if (!key || idx < 0) return null;
  return codeFor(key, offlineWindow(nowMs), idx + 1);
}

/** Spaces and dashes are what people add when they read a code aloud or paste it. */
export function normalizeOfflineCode(raw: string): string {
  return raw.replace(/[\s-]/g, "");
}

export type OfflineCheck =
  | { ok: true; minutes: OfflineDuration; window: number }
  | { ok: false; reason: "format" | "invalid" };

/** Verifies a typed code against this phone's copy of the key. Does not track reuse. */
export function checkOfflineCode(keyHex: string, raw: string, nowMs: number): OfflineCheck {
  const code = normalizeOfflineCode(raw);
  if (!/^[1-4]\d{7}$/.test(code)) return { ok: false, reason: "format" };
  const key = hexToBytes(keyHex);
  if (!key) return { ok: false, reason: "invalid" };
  const digit = Number(code[0]);
  const now = offlineWindow(nowMs);
  for (const window of [now, now - 1, now + 1]) {
    if (codeFor(key, window, digit) === code) return { ok: true, minutes: OFFLINE_DURATIONS[digit - 1], window };
  }
  return { ok: false, reason: "invalid" };
}

export const OFFLINE_MAX_FAILS = 5;
export const OFFLINE_LOCKOUT_MS = 15 * 60_000;

export interface OfflineAttempts {
  fails: number;
  lockedUntil: number;
}

/** After a wrong code: count it, and lock further tries for a while at the limit. */
export function registerFailure(state: OfflineAttempts, nowMs: number): OfflineAttempts {
  const fails = state.lockedUntil > 0 && nowMs >= state.lockedUntil ? 1 : state.fails + 1;
  return fails >= OFFLINE_MAX_FAILS ? { fails, lockedUntil: nowMs + OFFLINE_LOCKOUT_MS } : { fails, lockedUntil: 0 };
}

export function isLockedOut(state: OfflineAttempts, nowMs: number): boolean {
  return state.lockedUntil > nowMs;
}
