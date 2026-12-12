import { createPrivateKey, sign as cryptoSign, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import http2 from "node:http2";
import type { PushMessage } from "./fcm.js";

/**
 * APNs (Apple Push Notification service) sender, token-based auth (.p8 key),
 * HTTP/2 straight to Apple. Used for devices whose `Platform` is iOS: the app
 * registers the NATIVE APNs device token there (expo-notifications
 * `getDevicePushTokenAsync`), which FCM cannot deliver.
 *
 * Config (all optional — without them iOS sends are skipped, see
 * `isApnsConfigured`): APNS_KEY_ID, APNS_TEAM_ID, APNS_KEY_P8 | APNS_KEY_PATH,
 * APNS_ENV=production|sandbox, APNS_TOPIC (default com.wardyou.app).
 *
 * No third-party dependency: Node's http2 + crypto only.
 */

export type ApnsResult = "ok" | "invalid-token" | "failed";

export interface ApnsConfig {
  keyId: string;
  teamId: string;
  /** PEM contents of the .p8 key. */
  keyPem: string;
  env: "production" | "sandbox";
  topic: string;
}

export interface ApnsRequest {
  /** e.g. https://api.push.apple.com */
  origin: string;
  path: string;
  headers: Record<string, string>;
  body: string;
}
export interface ApnsResponse {
  status: number;
  body: string;
}
/** Injectable HTTP/2 transport (tests replace it). Rejects on transport errors. */
export type ApnsTransport = (req: ApnsRequest) => Promise<ApnsResponse>;

export const APNS_HOSTS = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
} as const;
export const DEFAULT_APNS_TOPIC = "com.wardyou.app";

/** Apple rejects provider tokens older than 60 min (ExpiredProviderToken) and
 *  asks not to mint a new one more often than every 20 min. 50 min is safely
 *  between the two. */
export const APNS_JWT_TTL_MS = 50 * 60_000;

// ---------------------------------------------------------------- config

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

/** Accepts the .p8 as PEM (real newlines or literal `\n`, which is what a
 *  single-line env var/secret usually ends up with) or as base64 of the PEM
 *  (same tolerance as FCM_SERVICE_ACCOUNT_JSON: base64 survives CLI quoting). */
export function normalizeP8(raw: string): string {
  let text = raw.trim();
  if (!text.includes("BEGIN")) text = Buffer.from(text, "base64").toString("utf8");
  return text.replace(/\\n/g, "\n").trim();
}

/** Pure env -> config. Returns null when anything required is missing/invalid
 *  (iOS push is then disabled, never a crash). */
export function loadApnsConfig(
  source: Record<string, string | undefined>,
  readFile: (path: string) => string = (p) => readFileSync(p, "utf8"),
): ApnsConfig | null {
  const keyId = source.APNS_KEY_ID?.trim();
  const teamId = source.APNS_TEAM_ID?.trim();
  if (!keyId || !teamId) return null;
  let pem: string | undefined;
  try {
    if (source.APNS_KEY_P8?.trim()) pem = normalizeP8(source.APNS_KEY_P8);
    else if (source.APNS_KEY_PATH?.trim()) pem = normalizeP8(readFile(source.APNS_KEY_PATH.trim()));
  } catch {
    return null;
  }
  if (!pem) return null;
  try {
    createPrivateKey(pem); // validate now so a bad key shows as "disabled", not as per-send failures
  } catch {
    return null;
  }
  const env = source.APNS_ENV?.trim().toLowerCase() === "sandbox" ? "sandbox" : "production";
  return { keyId, teamId, keyPem: pem, env, topic: source.APNS_TOPIC?.trim() || DEFAULT_APNS_TOPIC };
}

// ---------------------------------------------------------------- JWT

/** ES256 provider token. `iat` in seconds; JWS ES256 needs the raw r||s
 *  signature (ieee-p1363), not Node's default DER. */
export function signProviderJwt(cfg: Pick<ApnsConfig, "keyId" | "teamId">, key: KeyObject, nowMs: number): string {
  const header = b64url(JSON.stringify({ alg: "ES256", kid: cfg.keyId }));
  const claims = b64url(JSON.stringify({ iss: cfg.teamId, iat: Math.floor(nowMs / 1000) }));
  const input = `${header}.${claims}`;
  const sig = cryptoSign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" });
  return `${input}.${b64url(sig)}`;
}

// ---------------------------------------------------------------- payload

export type ApnsPushType = "alert" | "background";

export function apnsPushType(message: PushMessage): ApnsPushType {
  return message.dataOnly ? "background" : "alert";
}

/** Builds the APNs JSON body from the same PushMessage the FCM path takes.
 *
 *  `data` goes under a top-level `body` OBJECT: that is where expo-notifications
 *  reads `content.data` for remote notifications on iOS (NotificationRecords.swift
 *  `serializedNotificationData`), so the tap handler's `data.type` keeps working.
 *  The headless task's `extractType` also finds it there. */
export function buildApnsPayload(message: PushMessage): Record<string, unknown> {
  const data = message.data ?? {};
  if (message.dataOnly) {
    // Silent push. NOTE: iOS does NOT guarantee delivery of these (throttled by
    // a system budget, never delivered to an app the user force-quit, dropped in
    // Low Power Mode). Anything that must reach the user needs an alert push.
    return { aps: { "content-available": 1 }, body: data };
  }
  return {
    aps: {
      alert: { title: message.title, body: message.body },
      sound: "default",
      // SOS-class alerts break through Focus/Scheduled Summary. "critical"
      // (ignores the mute switch) needs an Apple entitlement we do not have.
      "interruption-level": message.highPriority ? "time-sensitive" : "active",
    },
    body: data,
  };
}

export function buildApnsHeaders(
  message: PushMessage,
  topic: string,
  jwt: string,
  nowMs: number,
): Record<string, string> {
  const type = apnsPushType(message);
  const headers: Record<string, string> = {
    authorization: `bearer ${jwt}`,
    "apns-topic": topic,
    "apns-push-type": type,
    // Apple requires priority 5 for background pushes (10 is rejected).
    "apns-priority": type === "background" ? "5" : "10",
    "content-type": "application/json",
  };
  if (type === "alert") {
    // A stale SOS is worse than none; other alerts may wait for a phone that
    // is off for a while. (Background pushes: omitted = deliver now or drop.)
    const ttlSec = message.highPriority ? 3600 : 24 * 3600;
    headers["apns-expiration"] = String(Math.floor(nowMs / 1000) + ttlSec);
  }
  return headers;
}

// ---------------------------------------------------------------- result mapping

/** Only these two mean "this token is dead": 410 Unregistered and 400
 *  BadDeviceToken. Everything else (403 provider-token problems, 429, 5xx,
 *  other 400 reasons like DeviceTokenNotForTopic/PayloadTooLarge, transport
 *  errors) must NOT delete the token. */
export function classifyApnsResponse(status: number, body: string): ApnsResult {
  if (status === 200) return "ok";
  if (status === 410) return "invalid-token";
  if (status === 400 && apnsReason(body) === "BadDeviceToken") return "invalid-token";
  return "failed";
}

function apnsReason(body: string): string {
  try {
    const r = (JSON.parse(body) as { reason?: unknown }).reason;
    return typeof r === "string" ? r : "";
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------- transport

/** Default transport: one long-lived HTTP/2 session per origin (Apple asks
 *  providers to reuse connections). Dropped on close/error/GOAWAY and
 *  re-opened on the next send. */
export function createHttp2Transport(timeoutMs = 10_000): ApnsTransport {
  const sessions = new Map<string, http2.ClientHttp2Session>();

  const getSession = (origin: string): http2.ClientHttp2Session => {
    const existing = sessions.get(origin);
    if (existing && !existing.closed && !existing.destroyed) return existing;
    const s = http2.connect(origin);
    const drop = () => {
      if (sessions.get(origin) === s) sessions.delete(origin);
    };
    s.on("error", drop);
    s.on("close", drop);
    s.on("goaway", drop);
    s.unref(); // an idle APNs connection must not keep the process alive
    sessions.set(origin, s);
    return s;
  };

  return (req) =>
    new Promise<ApnsResponse>((resolve, reject) => {
      let settled = false;
      const done = (fn: () => void) => {
        if (settled) return;
        settled = true;
        fn();
      };
      let stream: http2.ClientHttp2Stream;
      try {
        stream = getSession(req.origin).request({
          ":method": "POST",
          ":path": req.path,
          ...req.headers,
        });
      } catch (e) {
        done(() => reject(e));
        return;
      }
      stream.setTimeout(timeoutMs, () => {
        stream.close(http2.constants.NGHTTP2_CANCEL);
        done(() => reject(new Error("apns timeout")));
      });
      let status = 0;
      const chunks: Buffer[] = [];
      stream.on("response", (h) => {
        status = Number(h[":status"] ?? 0);
      });
      stream.on("data", (c: Buffer) => chunks.push(c));
      stream.on("end", () => done(() => resolve({ status, body: Buffer.concat(chunks).toString("utf8") })));
      stream.on("error", (e) => done(() => reject(e)));
      stream.end(req.body);
    });
}

// ---------------------------------------------------------------- sender

export interface ApnsSender {
  isConfigured(): boolean;
  send(deviceToken: string, message: PushMessage): Promise<ApnsResult>;
}

export interface ApnsSenderDeps {
  config: ApnsConfig | null;
  transport?: ApnsTransport;
  now?: () => number;
  log?: (msg: string) => void;
}

export function createApnsSender(deps: ApnsSenderDeps): ApnsSender {
  const { config } = deps;
  const transport = deps.transport ?? createHttp2Transport();
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m) => console.warn(m));
  const key = config ? createPrivateKey(config.keyPem) : null;
  let cached: { jwt: string; mintedAt: number } | null = null;

  const providerToken = (): string => {
    const t = now();
    if (!cached || t - cached.mintedAt >= APNS_JWT_TTL_MS) {
      cached = { jwt: signProviderJwt(config!, key!, t), mintedAt: t };
    }
    return cached.jwt;
  };

  return {
    isConfigured: () => !!config,
    async send(deviceToken, message) {
      if (!config || !key) return "failed";
      let res: ApnsResponse;
      try {
        res = await transport({
          origin: APNS_HOSTS[config.env],
          path: `/3/device/${deviceToken}`,
          headers: buildApnsHeaders(message, config.topic, providerToken(), now()),
          body: JSON.stringify(buildApnsPayload(message)),
        });
      } catch (e) {
        // Transport failure: never evidence about the token.
        log(`[apns] transport error: ${e instanceof Error ? e.message : "unknown"}`);
        return "failed";
      }
      const result = classifyApnsResponse(res.status, res.body);
      if (result !== "ok") {
        log(`[apns] ${result} status=${res.status} reason=${apnsReason(res.body) || "-"} type=${apnsPushType(message)}`);
        // The provider token itself was refused: drop the cache so the next
        // send mints a fresh one (clock skew / key rotation), instead of
        // failing for up to 50 minutes.
        if (res.status === 403) cached = null;
      }
      return result;
    },
  };
}

// ---------------------------------------------------------------- default singleton

let defaultSender: ApnsSender | null = null;
let warnedDisabled = false;

function getDefaultSender(): ApnsSender {
  if (!defaultSender) {
    defaultSender = createApnsSender({ config: loadApnsConfig(process.env) });
  }
  return defaultSender;
}

export function isApnsConfigured(): boolean {
  return getDefaultSender().isConfigured();
}

export function sendApns(deviceToken: string, message: PushMessage): Promise<ApnsResult> {
  return getDefaultSender().send(deviceToken, message);
}

/** Logs ONCE that iOS pushes are being skipped (called when an iOS device with
 *  a token is found while APNs is not configured). */
export function warnApnsDisabledOnce(): void {
  if (warnedDisabled) return;
  warnedDisabled = true;
  console.warn("[apns] APNs not configured (APNS_KEY_ID/APNS_TEAM_ID/APNS_KEY_P8|APNS_KEY_PATH): iOS pushes are skipped");
}
