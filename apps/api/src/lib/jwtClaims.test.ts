import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import { jwtPluginOptions } from "./jwtOptions.js";

// Regressao do achado de 2026-09-09: opcoes por chamada SUBSTITUEM as do plugin
// no @fastify/jwt, entao assinar so com { expiresIn } emitia token sem iss/aud
// e o allowedIss/allowedAud do verify nao validava nada.
async function build() {
  const app = Fastify();
  await app.register(jwt, jwtPluginOptions("test-secret-test-secret-1234", "WardYou", "WardYou.App"));
  return app;
}

test("assinar com opcoes por chamada SEM iss/aud perde os claims (o bug)", async () => {
  const app = await build();
  const token = app.jwt.sign({ sub: "u", email: "e@x.com", name: "N" }, { expiresIn: "15m" });
  const p = app.jwt.decode<{ iss?: string; aud?: string }>(token)!;
  assert.equal(p.iss, undefined);
  assert.equal(p.aud, undefined);
});

test("assinar com iss/aud explicitos emite os claims e e aceito pelo verify", async () => {
  const app = await build();
  const token = app.jwt.sign({ sub: "u", email: "e@x.com", name: "N" }, { expiresIn: "15m", iss: "WardYou", aud: "WardYou.App" });
  const p = app.jwt.verify<{ iss: string; aud: string; sub: string }>(token);
  assert.equal(p.iss, "WardYou");
  assert.equal(p.aud, "WardYou.App");
});

test("token com issuer errado e rejeitado", async () => {
  const app = await build();
  const token = app.jwt.sign({ sub: "u", email: "e@x.com", name: "N" }, { expiresIn: "15m", iss: "Outro", aud: "WardYou.App" });
  assert.throws(() => app.jwt.verify(token));
});

// Achado de 2026-12-06: no fast-jwt, allowedIss/allowedAud PULAM o claim
// ausente. Sem requiredClaims, um token sem iss/aud (ou sem exp) era aceito.
test("token SEM iss/aud e rejeitado (requiredClaims)", async () => {
  const app = await build();
  const token = app.jwt.sign({ sub: "u", email: "e@x.com", name: "N" }, { expiresIn: "15m" });
  assert.throws(() => app.jwt.verify(token), /iss claim is required/);
});

test("token SEM exp e rejeitado (requiredClaims)", async () => {
  const app = await build();
  const token = app.jwt.sign({ sub: "u", email: "e@x.com", name: "N" }, { iss: "WardYou", aud: "WardYou.App" });
  assert.throws(() => app.jwt.verify(token), /exp claim is required/);
});
