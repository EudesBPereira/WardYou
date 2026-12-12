import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createPublicKey, verify } from "node:crypto";
import {
  APNS_JWT_TTL_MS,
  buildApnsHeaders,
  buildApnsPayload,
  classifyApnsResponse,
  createApnsSender,
  loadApnsConfig,
  type ApnsConfig,
  type ApnsRequest,
  type ApnsResponse,
} from "./apns.js";
import { dispatchToDevices, providerFor, type ProviderSender } from "./pushRouter.js";
import type { PushMessage } from "./fcm.js";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const CFG: ApnsConfig = { keyId: "ABC123DEFG", teamId: "TEAM123456", keyPem: PEM, env: "production", topic: "com.wardyou.app" };

const ALERT: PushMessage = { title: "T", body: "B", data: { type: "task-completion", id: "1" } };
const SOS: PushMessage = { title: "SOS", body: "ajuda", data: { type: "sos" }, highPriority: true };
const SILENT: PushMessage = { title: "", body: "", data: { type: "trip-resume" }, dataOnly: true };

function fakeTransport(responses: ApnsResponse[] | (() => ApnsResponse)) {
  const calls: ApnsRequest[] = [];
  const queue = Array.isArray(responses) ? [...responses] : null;
  return {
    calls,
    transport: async (req: ApnsRequest) => {
      calls.push(req);
      if (typeof responses === "function") return responses();
      return queue!.shift() ?? { status: 200, body: "" };
    },
  };
}
const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

// ---------- JWT

test("JWT: header ES256+kid, claims iss+iat, assinatura valida (r||s)", async () => {
  const t = fakeTransport([{ status: 200, body: "" }]);
  const NOW = 1_700_000_000_000;
  const s = createApnsSender({ config: CFG, transport: t.transport, now: () => NOW, log: () => {} });
  await s.send("aa", ALERT);
  const auth = t.calls[0].headers.authorization;
  assert.match(auth, /^bearer /);
  const [h, c, sig] = auth.slice(7).split(".");
  assert.deepEqual(decode(h), { alg: "ES256", kid: "ABC123DEFG" });
  assert.deepEqual(decode(c), { iss: "TEAM123456", iat: Math.floor(NOW / 1000) });
  assert.equal(Buffer.from(sig, "base64url").length, 64); // ieee-p1363, nao DER
  const ok = verify("sha256", Buffer.from(`${h}.${c}`), { key: createPublicKey(PEM), dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
  assert.equal(ok, true);
});

test("JWT: cacheado dentro da janela e renovado depois dela", async () => {
  const t = fakeTransport(() => ({ status: 200, body: "" }));
  let now = 1_700_000_000_000;
  const s = createApnsSender({ config: CFG, transport: t.transport, now: () => now, log: () => {} });
  await s.send("aa", ALERT);
  now += APNS_JWT_TTL_MS - 1000;
  await s.send("bb", ALERT);
  assert.equal(t.calls[1].headers.authorization, t.calls[0].headers.authorization);
  now += 2000; // passou de 50 min
  await s.send("cc", ALERT);
  assert.notEqual(t.calls[2].headers.authorization, t.calls[0].headers.authorization);
  assert.ok(APNS_JWT_TTL_MS < 60 * 60_000, "tem de renovar antes dos 60 min da Apple");
});

test("JWT: 403 descarta o token em cache", async () => {
  const t = fakeTransport([
    { status: 403, body: '{"reason":"ExpiredProviderToken"}' },
    { status: 200, body: "" },
  ]);
  let now = 1_700_000_000_000;
  const s = createApnsSender({ config: CFG, transport: t.transport, now: () => now, log: () => {} });
  assert.equal(await s.send("aa", ALERT), "failed");
  now += 1000;
  await s.send("aa", ALERT);
  assert.notEqual(t.calls[1].headers.authorization, t.calls[0].headers.authorization);
});

// ---------- headers / payload

test("headers: alerta = push-type alert, priority 10, topic, expiracao", () => {
  const h = buildApnsHeaders(ALERT, "com.wardyou.app", "JWT", 1_000_000_000_000);
  assert.equal(h["apns-push-type"], "alert");
  assert.equal(h["apns-priority"], "10");
  assert.equal(h["apns-topic"], "com.wardyou.app");
  assert.equal(h.authorization, "bearer JWT");
  assert.equal(h["apns-expiration"], String(1_000_000_000 + 24 * 3600));
});

test("headers: SOS expira em 1h; silencioso = background, priority 5, sem expiracao", () => {
  assert.equal(buildApnsHeaders(SOS, "t", "J", 0)["apns-expiration"], "3600");
  const h = buildApnsHeaders(SILENT, "com.wardyou.app", "J", 0);
  assert.equal(h["apns-push-type"], "background");
  assert.equal(h["apns-priority"], "5");
  assert.equal(h["apns-expiration"], undefined);
});

test("payload: alerta leva title/body, som, interruption-level e data em `body`", () => {
  const p = buildApnsPayload(ALERT) as { aps: Record<string, unknown>; body: unknown };
  assert.deepEqual(p.aps.alert, { title: "T", body: "B" });
  assert.equal(p.aps.sound, "default");
  assert.equal(p.aps["interruption-level"], "active");
  assert.deepEqual(p.body, { type: "task-completion", id: "1" });
});

test("payload: SOS = time-sensitive (nunca critical)", () => {
  const p = buildApnsPayload(SOS) as { aps: Record<string, unknown> };
  assert.equal(p.aps["interruption-level"], "time-sensitive");
  assert.notEqual(p.aps["interruption-level"], "critical");
});

test("payload: silencioso = content-available 1, sem alert/sound", () => {
  const p = buildApnsPayload(SILENT) as { aps: Record<string, unknown>; body: unknown };
  assert.deepEqual(p.aps, { "content-available": 1 });
  assert.deepEqual(p.body, { type: "trip-resume" });
});

test("request: host por ambiente e path com o token", async () => {
  const t = fakeTransport([{ status: 200, body: "" }, { status: 200, body: "" }]);
  const prod = createApnsSender({ config: CFG, transport: t.transport, log: () => {} });
  const sand = createApnsSender({ config: { ...CFG, env: "sandbox" }, transport: t.transport, log: () => {} });
  await prod.send("tok1", ALERT);
  await sand.send("tok2", ALERT);
  assert.equal(t.calls[0].origin, "https://api.push.apple.com");
  assert.equal(t.calls[0].path, "/3/device/tok1");
  assert.equal(t.calls[1].origin, "https://api.sandbox.push.apple.com");
});

// ---------- invalidation

test("invalidacao: so 410 e 400 BadDeviceToken", () => {
  assert.equal(classifyApnsResponse(200, ""), "ok");
  assert.equal(classifyApnsResponse(410, '{"reason":"Unregistered"}'), "invalid-token");
  assert.equal(classifyApnsResponse(400, '{"reason":"BadDeviceToken"}'), "invalid-token");
  for (const [st, body] of [
    [400, '{"reason":"DeviceTokenNotForTopic"}'],
    [400, '{"reason":"PayloadTooLarge"}'],
    [400, "nao-json"],
    [403, '{"reason":"InvalidProviderToken"}'],
    [429, '{"reason":"TooManyRequests"}'],
    [500, ""],
    [503, '{"reason":"ServiceUnavailable"}'],
  ] as const) {
    assert.equal(classifyApnsResponse(st, body), "failed", `${st} ${body}`);
  }
});

test("erro de transporte (rejeicao) = failed, nunca invalid-token", async () => {
  const s = createApnsSender({
    config: CFG,
    transport: async () => {
      throw new Error("ECONNRESET");
    },
    log: () => {},
  });
  assert.equal(await s.send("aa", ALERT), "failed");
});

test("log nao contem o token do aparelho", async () => {
  const logs: string[] = [];
  const s = createApnsSender({
    config: CFG,
    transport: async () => ({ status: 410, body: '{"reason":"Unregistered"}' }),
    log: (m) => logs.push(m),
  });
  await s.send("SECRET-DEVICE-TOKEN", ALERT);
  assert.ok(logs.length > 0);
  assert.ok(logs.every((l) => !l.includes("SECRET-DEVICE-TOKEN")));
});

// ---------- config

test("config: ausente/incompleta/invalida = null (desligado)", () => {
  assert.equal(loadApnsConfig({}), null);
  assert.equal(loadApnsConfig({ APNS_KEY_ID: "K", APNS_TEAM_ID: "T" }), null);
  assert.equal(loadApnsConfig({ APNS_KEY_ID: "K", APNS_TEAM_ID: "T", APNS_KEY_P8: "lixo" }), null);
});

test("config: aceita PEM, PEM com \\n literal, base64 e caminho; default topic/env", () => {
  const base = { APNS_KEY_ID: "K", APNS_TEAM_ID: "T" };
  assert.ok(loadApnsConfig({ ...base, APNS_KEY_P8: PEM }));
  assert.ok(loadApnsConfig({ ...base, APNS_KEY_P8: PEM.replace(/\n/g, "\\n") }));
  assert.ok(loadApnsConfig({ ...base, APNS_KEY_P8: Buffer.from(PEM).toString("base64") }));
  const viaPath = loadApnsConfig({ ...base, APNS_KEY_PATH: "/x/key.p8" }, () => PEM);
  assert.equal(viaPath?.topic, "com.wardyou.app");
  assert.equal(viaPath?.env, "production");
  assert.equal(loadApnsConfig({ ...base, APNS_KEY_P8: PEM, APNS_ENV: "sandbox", APNS_TOPIC: "x.y" })?.env, "sandbox");
  assert.equal(loadApnsConfig({ ...base, APNS_KEY_PATH: "/nao/existe" }, () => { throw new Error("ENOENT"); }), null);
});

test("sender sem config: nao configurado e send = failed", async () => {
  const s = createApnsSender({ config: null, log: () => {} });
  assert.equal(s.isConfigured(), false);
  assert.equal(await s.send("aa", ALERT), "failed");
});

// ---------- platform routing

function senderSpy(result: "ok" | "invalid-token" | "failed" | "throw", configured = true) {
  const sent: string[] = [];
  let skipped = 0;
  const sender: ProviderSender = {
    configured,
    send: async (token) => {
      sent.push(token);
      if (result === "throw") throw new Error("boom");
      return result;
    },
    onSkipped: () => {
      skipped++;
    },
  };
  return { sender, sent, skipped: () => skipped };
}

test("roteamento: iOS -> APNs, Android -> FCM, case-insensitive", async () => {
  assert.equal(providerFor("iOS"), "apns");
  assert.equal(providerFor("ios"), "apns");
  assert.equal(providerFor("Android"), "fcm");
  assert.equal(providerFor("Windows"), "fcm");
  const fcm = senderSpy("ok");
  const apns = senderSpy("ok");
  const invalid = await dispatchToDevices(
    [
      { Id: "1", Platform: "Android", PushToken: "a-tok" },
      { Id: "2", Platform: "iOS", PushToken: "i-tok" },
      { Id: "3", Platform: "ios", PushToken: null },
    ],
    ALERT,
    { fcm: fcm.sender, apns: apns.sender },
  );
  assert.deepEqual(fcm.sent, ["a-tok"]);
  assert.deepEqual(apns.sent, ["i-tok"]);
  assert.deepEqual(invalid, []);
});

test("roteamento: provedor nao configurado pula (sem apagar token), avisa 1x", async () => {
  const fcm = senderSpy("ok");
  const apns = senderSpy("invalid-token", false);
  const invalid = await dispatchToDevices(
    [
      { Id: "1", Platform: "iOS", PushToken: "i1" },
      { Id: "2", Platform: "iOS", PushToken: "i2" },
    ],
    ALERT,
    { fcm: fcm.sender, apns: apns.sender },
  );
  assert.deepEqual(apns.sent, []);
  assert.equal(apns.skipped(), 1);
  assert.deepEqual(invalid, []);
});

test("invalidacao no roteador: so invalid-token devolve o id; failed e excecao nao", async () => {
  const devs = [{ Id: "ios1", Platform: "iOS", PushToken: "t" }];
  const run = (r: "ok" | "invalid-token" | "failed" | "throw") =>
    dispatchToDevices(devs, ALERT, { fcm: senderSpy("ok").sender, apns: senderSpy(r).sender });
  assert.deepEqual(await run("invalid-token"), ["ios1"]);
  assert.deepEqual(await run("failed"), []);
  assert.deepEqual(await run("throw"), []);
  assert.deepEqual(await run("ok"), []);
});

test("um iOS invalido nao afeta o Android do mesmo usuario", async () => {
  const fcm = senderSpy("ok");
  const apns = senderSpy("invalid-token");
  const invalid = await dispatchToDevices(
    [
      { Id: "and", Platform: "Android", PushToken: "a" },
      { Id: "ios", Platform: "iOS", PushToken: "i" },
    ],
    SILENT,
    { fcm: fcm.sender, apns: apns.sender },
  );
  assert.deepEqual(invalid, ["ios"]);
  assert.deepEqual(fcm.sent, ["a"]);
});
