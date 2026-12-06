import { test } from "node:test";
import assert from "node:assert/strict";
import { AttemptLimiter } from "./rateLimit.js";
import { withKeyedLock } from "./keyedLock.js";
import { redactUrl } from "./logRedact.js";
import { AppError } from "./errors.js";
import { isDuplicateSosTrigger, SOS_DEDUP_WINDOW_MS } from "../routes/sos.js";

test("AttemptLimiter bloqueia depois do teto e libera ao fim da janela", () => {
  let t = 1_000;
  const l = new AttemptLimiter(3, 60_000, () => t);
  l.assertAllowed("a");
  l.hit("a");
  l.hit("a");
  l.assertAllowed("a"); // 2 de 3: ainda passa
  l.hit("a");
  assert.throws(() => l.assertAllowed("a"), (e: unknown) => e instanceof AppError && e.status === 429);
  l.assertAllowed("outra-chave"); // chaves sao independentes
  t += 60_001;
  l.assertAllowed("a"); // janela expirou
});

test("AttemptLimiter.reset zera a chave (login correto)", () => {
  const l = new AttemptLimiter(2, 60_000);
  l.hit("x");
  l.hit("x");
  assert.equal(l.remaining("x"), 0);
  l.reset("x");
  assert.equal(l.remaining("x"), 2);
});

test("withKeyedLock serializa a mesma chave (procura-e-cria vira atomico)", async () => {
  let aberto: string | null = null;
  const criados: string[] = [];
  const disparar = async (id: string) =>
    withKeyedLock("sos:u1", async () => {
      // simula findFirst -> await -> create
      const jaTem = aberto;
      await new Promise((r) => setTimeout(r, 5));
      if (jaTem) return "duplicado";
      aberto = id;
      criados.push(id);
      return "criado";
    });
  const r = await Promise.all([disparar("a"), disparar("b"), disparar("c"), disparar("d")]);
  assert.deepEqual(r, ["criado", "duplicado", "duplicado", "duplicado"]);
  assert.deepEqual(criados, ["a"]);
});

test("withKeyedLock: sem lock a mesma corrida cria varios (controle do teste)", async () => {
  let aberto: string | null = null;
  const criados: string[] = [];
  const disparar = async (id: string) => {
    const jaTem = aberto;
    await new Promise((r) => setTimeout(r, 5));
    if (jaTem) return;
    aberto = id;
    criados.push(id);
  };
  await Promise.all([disparar("a"), disparar("b")]);
  assert.equal(criados.length, 2);
});

test("withKeyedLock: uma falha nao envenena a fila", async () => {
  await assert.rejects(withKeyedLock("k", async () => { throw new Error("x"); }));
  assert.equal(await withKeyedLock("k", async () => 7), 7);
});

test("withKeyedLock: chaves diferentes nao se bloqueiam", async () => {
  const ordem: string[] = [];
  await Promise.all([
    withKeyedLock("a", async () => { await new Promise((r) => setTimeout(r, 20)); ordem.push("a"); }),
    withKeyedLock("b", async () => { ordem.push("b"); }),
  ]);
  assert.deepEqual(ordem, ["b", "a"]);
});

test("redactUrl esconde token/code/state mas preserva o resto", () => {
  assert.equal(redactUrl("/api/v1/auth/reset-password?token=abc123"), "/api/v1/auth/reset-password?token=[redacted]");
  assert.equal(
    redactUrl("/api/v1/auth/external/google/complete?code=4%2F0A&state=xyz&scope=email"),
    "/api/v1/auth/external/google/complete?code=[redacted]&state=[redacted]&scope=email",
  );
  assert.equal(redactUrl("/health"), "/health");
});

test("deduplicacao de SOS so vale dentro da janela (SOS reconhecido e esquecido nao bloqueia o proximo)", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  assert.equal(isDuplicateSosTrigger(new Date(now.getTime() - 1_000), now), true);
  assert.equal(isDuplicateSosTrigger(new Date(now.getTime() - SOS_DEDUP_WINDOW_MS + 1), now), true);
  assert.equal(isDuplicateSosTrigger(new Date(now.getTime() - SOS_DEDUP_WINDOW_MS), now), false);
  assert.equal(isDuplicateSosTrigger(new Date(now.getTime() - 3 * 3_600_000), now), false);
});
