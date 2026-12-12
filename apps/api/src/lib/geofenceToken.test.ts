import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import { jwtPluginOptions, GEOFENCE_AUDIENCE, GEOFENCE_SCOPE, ANTIFURTO_AUDIENCE } from "./jwtOptions.js";
import { signGeofenceToken, verifyGeofenceToken } from "./geofenceToken.js";
import { signAntifurtoToken, verifyAntifurtoToken } from "./antifurtoToken.js";

const SECRET = "test-secret-test-secret-1234";
const ISS = "WardYou";
const APP_AUD = "WardYou.App";

// Mesma configuracao do server.ts (jwtPluginOptions), nao uma copia.
async function build() {
  const app = Fastify();
  await app.register(jwt, jwtPluginOptions(SECRET, ISS, APP_AUD));
  return app;
}

const sign = (app: Awaited<ReturnType<typeof build>>, payload: object, opts: object) =>
  app.jwt.sign(payload as never, opts as never);

test("token do geofence emitido e aceito, devolve o userId e vence em 30 dias", async () => {
  const app = await build();
  const { token, expiresAt } = signGeofenceToken(app, "user-1", ISS);
  assert.equal(verifyGeofenceToken(app, token, ISS), "user-1");
  const p = app.jwt.decode<{ aud: string; iss: string; scope: string; exp: number; iat: number }>(token)!;
  assert.equal(p.aud, GEOFENCE_AUDIENCE);
  assert.equal(p.iss, ISS);
  assert.equal(p.scope, GEOFENCE_SCOPE);
  assert.equal(p.exp - p.iat, 30 * 24 * 3600);
  assert.ok(Math.abs(new Date(expiresAt).getTime() - p.exp * 1000) < 5000);
});

test("o guard NORMAL (app.authenticate) rejeita o token do geofence (aud diferente)", async () => {
  const app = await build();
  const { token } = signGeofenceToken(app, "user-1", ISS);
  assert.throws(() => app.jwt.verify(token), /aud claim value is not allowed/);
});

test("o geofence REJEITA o access token normal (aud do app, sem scope)", async () => {
  const app = await build();
  const access = sign(app, { sub: "u", email: "e@x.com", name: "N" }, { expiresIn: "15m", iss: ISS, aud: APP_AUD });
  assert.equal(verifyGeofenceToken(app, access, ISS), null);
});

test("tokens escopados nao se trocam: antifurto nao vale no geofence e vice-versa", async () => {
  const app = await build();
  assert.equal(verifyGeofenceToken(app, signAntifurtoToken(app, "u", ISS).token, ISS), null);
  assert.equal(verifyAntifurtoToken(app, signGeofenceToken(app, "u", ISS).token, ISS), null);
});

test("aud/scope errados, sem scope, sem exp, sem sub, vencido e lixo sao rejeitados", async () => {
  const app = await build();
  const base = { sub: "u", scope: GEOFENCE_SCOPE };
  assert.equal(verifyGeofenceToken(app, sign(app, base, { expiresIn: "1d", iss: ISS, aud: APP_AUD }), ISS), null);
  assert.equal(verifyGeofenceToken(app, sign(app, base, { expiresIn: "1d", iss: ISS, aud: ANTIFURTO_AUDIENCE }), ISS), null);
  assert.equal(verifyGeofenceToken(app, sign(app, { sub: "u", scope: "outra" }, { expiresIn: "1d", iss: ISS, aud: GEOFENCE_AUDIENCE }), ISS), null);
  assert.equal(verifyGeofenceToken(app, sign(app, { sub: "u" }, { expiresIn: "1d", iss: ISS, aud: GEOFENCE_AUDIENCE }), ISS), null);
  assert.equal(verifyGeofenceToken(app, sign(app, base, { iss: ISS, aud: GEOFENCE_AUDIENCE }), ISS), null);
  assert.equal(verifyGeofenceToken(app, sign(app, { scope: GEOFENCE_SCOPE }, { expiresIn: "1d", iss: ISS, aud: GEOFENCE_AUDIENCE }), ISS), null);
  assert.equal(verifyGeofenceToken(app, sign(app, base, { expiresIn: "-1s", iss: ISS, aud: GEOFENCE_AUDIENCE }), ISS), null);
  assert.equal(verifyGeofenceToken(app, sign(app, base, { expiresIn: "1d", iss: "Outro", aud: GEOFENCE_AUDIENCE }), ISS), null);
  assert.equal(verifyGeofenceToken(app, "isso.nao.e-jwt", ISS), null);
});

test("assinatura de outro segredo e rejeitada", async () => {
  const app = await build();
  const outro = Fastify();
  await outro.register(jwt, jwtPluginOptions("outro-segredo-outro-segredo-9999", ISS, APP_AUD));
  assert.equal(verifyGeofenceToken(app, signGeofenceToken(outro, "u", ISS).token, ISS), null);
});
