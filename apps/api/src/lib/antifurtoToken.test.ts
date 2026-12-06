import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import { jwtPluginOptions, ANTIFURTO_AUDIENCE, ANTIFURTO_SCOPE } from "./jwtOptions.js";
import { signAntifurtoToken, verifyAntifurtoToken } from "./antifurtoToken.js";
import { resolveNativeCapturedAt } from "../routes/sos.js";

const SECRET = "test-secret-test-secret-1234";
const ISS = "WardYou";
const APP_AUD = "WardYou.App";

// Mesma configuracao do server.ts (jwtPluginOptions), nao uma copia.
async function build() {
  const app = Fastify();
  await app.register(jwt, jwtPluginOptions(SECRET, ISS, APP_AUD));
  return app;
}

// Assina qualquer payload/opcoes para montar tokens malformados de proposito.
const sign = (app: Awaited<ReturnType<typeof build>>, payload: object, opts: object) =>
  app.jwt.sign(payload as never, opts as never);

test("token escopado emitido e aceito, devolve o userId e vence em 30 dias", async () => {
  const app = await build();
  const { token, expiresAt } = signAntifurtoToken(app, "user-1", ISS);
  assert.equal(verifyAntifurtoToken(app, token, ISS), "user-1");
  const p = app.jwt.decode<{ aud: string; iss: string; scope: string; exp: number; iat: number }>(token)!;
  assert.equal(p.aud, ANTIFURTO_AUDIENCE);
  assert.equal(p.iss, ISS);
  assert.equal(p.scope, ANTIFURTO_SCOPE);
  assert.equal(p.exp - p.iat, 30 * 24 * 3600);
  assert.ok(Math.abs(new Date(expiresAt).getTime() - p.exp * 1000) < 5000);
});

test("o guard NORMAL rejeita o token escopado (aud diferente)", async () => {
  const app = await build();
  const { token } = signAntifurtoToken(app, "user-1", ISS);
  assert.throws(() => app.jwt.verify(token), /aud claim value is not allowed/);
});

test("o escopado REJEITA o access token normal (aud do app, sem scope)", async () => {
  const app = await build();
  const access = sign(app, { sub: "u", email: "e@x.com", name: "N" }, { expiresIn: "15m", iss: ISS, aud: APP_AUD });
  assert.equal(verifyAntifurtoToken(app, access, ISS), null);
});

test("aud errada e rejeitada mesmo com scope certo", async () => {
  const app = await build();
  const t = sign(app, { sub: "u", scope: ANTIFURTO_SCOPE }, { expiresIn: "1d", iss: ISS, aud: APP_AUD });
  assert.equal(verifyAntifurtoToken(app, t, ISS), null);
});

test("scope errado e rejeitado mesmo com aud certa", async () => {
  const app = await build();
  const t = sign(app, { sub: "u", scope: "outra-coisa" }, { expiresIn: "1d", iss: ISS, aud: ANTIFURTO_AUDIENCE });
  assert.equal(verifyAntifurtoToken(app, t, ISS), null);
});

test("sem scope e rejeitado (requiredClaims)", async () => {
  const app = await build();
  const t = sign(app, { sub: "u" }, { expiresIn: "1d", iss: ISS, aud: ANTIFURTO_AUDIENCE });
  assert.equal(verifyAntifurtoToken(app, t, ISS), null);
});

test("sem exp e rejeitado: token escopado nunca pode valer para sempre", async () => {
  const app = await build();
  const t = sign(app, { sub: "u", scope: ANTIFURTO_SCOPE }, { iss: ISS, aud: ANTIFURTO_AUDIENCE });
  assert.equal(verifyAntifurtoToken(app, t, ISS), null);
});

test("sem aud ou sem iss e rejeitado", async () => {
  const app = await build();
  const semAud = sign(app, { sub: "u", scope: ANTIFURTO_SCOPE }, { expiresIn: "1d", iss: ISS });
  const semIss = sign(app, { sub: "u", scope: ANTIFURTO_SCOPE }, { expiresIn: "1d", aud: ANTIFURTO_AUDIENCE });
  assert.equal(verifyAntifurtoToken(app, semAud, ISS), null);
  assert.equal(verifyAntifurtoToken(app, semIss, ISS), null);
});

test("issuer errado, token vencido, lixo e assinatura de outro segredo sao rejeitados", async () => {
  const app = await build();
  const base = { sub: "u", scope: ANTIFURTO_SCOPE };
  assert.equal(verifyAntifurtoToken(app, sign(app, base, { expiresIn: "1d", iss: "Outro", aud: ANTIFURTO_AUDIENCE }), ISS), null);
  assert.equal(verifyAntifurtoToken(app, sign(app, base, { expiresIn: "-1s", iss: ISS, aud: ANTIFURTO_AUDIENCE }), ISS), null);
  assert.equal(verifyAntifurtoToken(app, "isso.nao.e-jwt", ISS), null);

  const outro = Fastify();
  await outro.register(jwt, jwtPluginOptions("outro-segredo-outro-segredo-9999", ISS, APP_AUD));
  const forjado = signAntifurtoToken(outro, "u", ISS).token;
  assert.equal(verifyAntifurtoToken(app, forjado, ISS), null);
});

test("sem sub e rejeitado", async () => {
  const app = await build();
  const t = sign(app, { scope: ANTIFURTO_SCOPE }, { expiresIn: "1d", iss: ISS, aud: ANTIFURTO_AUDIENCE });
  assert.equal(verifyAntifurtoToken(app, t, ISS), null);
});

test("resolveNativeCapturedAt: usa o horario do aparelho so quando plausivel", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  assert.equal(resolveNativeCapturedAt(now.getTime() - 30_000, now).getTime(), now.getTime() - 30_000);
  assert.equal(resolveNativeCapturedAt(undefined, now).getTime(), now.getTime());
  assert.equal(resolveNativeCapturedAt(now.getTime() + 3_600_000, now).getTime(), now.getTime()); // futuro
  assert.equal(resolveNativeCapturedAt(0, now).getTime(), now.getTime()); // epoch zero
  assert.equal(resolveNativeCapturedAt(Number.NaN, now).getTime(), now.getTime());
});
