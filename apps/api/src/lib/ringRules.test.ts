import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decideRing,
  retryAfterSeconds,
  ringViewStatus,
  statusForAck,
  RING_BURST_MAX,
  RING_BURST_WINDOW_MS,
  RING_COOLDOWN_MS,
  RING_NO_RESPONSE_MS,
  RING_STATUS,
  type RingInput,
} from "./ringRules.js";
import { ROLE } from "../services/familyRoles.js";

const NOW = 1_800_000_000_000;
const base: RingInput = {
  actorRole: ROLE.guardian,
  targetRole: ROLE.child,
  actorIsTarget: false,
  consent: true,
  recentRingsMs: [],
  nowMs: NOW,
};
const deny = (p: Partial<RingInput>) => decideRing({ ...base, ...p });

test("responsavel toca crianca com consentimento: ok", () => {
  assert.deepEqual(decideRing(base), { ok: true });
  assert.deepEqual(deny({ actorRole: ROLE.admin }), { ok: true });
});

test("so admin/responsavel toca: membro, crianca, idoso e dependente nao", () => {
  for (const r of [ROLE.member, ROLE.child, ROLE.elder, ROLE.dependent]) {
    assert.deepEqual(deny({ actorRole: r }), { ok: false, reason: "NOT_MANAGER" });
  }
});

test("quem nao e membro ativo, ou o alvo que nao e, nao toca", () => {
  assert.deepEqual(deny({ actorRole: null }), { ok: false, reason: "NOT_MEMBER" });
  assert.deepEqual(deny({ targetRole: null }), { ok: false, reason: "TARGET_NOT_MEMBER" });
});

test("nao toca o proprio aparelho", () => {
  assert.deepEqual(deny({ actorIsTarget: true }), { ok: false, reason: "SELF" });
});

test("sem consentimento: CONSENT_REQUIRED, mesmo dentro do cooldown (mensagem certa primeiro)", () => {
  assert.deepEqual(deny({ consent: false }), { ok: false, reason: "CONSENT_REQUIRED" });
  assert.deepEqual(deny({ consent: false, recentRingsMs: [NOW - 1000] }), { ok: false, reason: "CONSENT_REQUIRED" });
});

test("cooldown de 60 s: bloqueia com a espera restante e libera exatamente no limite", () => {
  const d = deny({ recentRingsMs: [NOW - 20_000] });
  assert.equal(d.ok, false);
  if (!d.ok) {
    assert.equal(d.reason, "COOLDOWN");
    assert.equal(d.retryAfterMs, RING_COOLDOWN_MS - 20_000);
  }
  assert.deepEqual(deny({ recentRingsMs: [NOW - RING_COOLDOWN_MS] }), { ok: true });
  assert.deepEqual(deny({ recentRingsMs: [NOW - RING_COOLDOWN_MS - 1] }), { ok: true });
});

test("o cooldown olha o toque MAIS RECENTE, nao o primeiro da lista", () => {
  const d = deny({ recentRingsMs: [NOW - 300_000, NOW - 10_000, NOW - 200_000] });
  assert.equal(d.ok, false);
  if (!d.ok) assert.equal(d.reason, "COOLDOWN");
});

test("rajada: 5 toques em 10 min bloqueiam mesmo respeitando o cooldown", () => {
  // 10 toques espacados de 61 s: nenhum esta em cooldown, todos dentro da janela de 10 min.
  const rings = Array.from({ length: RING_BURST_MAX }, (_, i) => NOW - (i + 1) * 61_000);
  const d = deny({ recentRingsMs: rings });
  assert.equal(d.ok, false);
  if (!d.ok) {
    assert.equal(d.reason, "BURST_LIMIT");
    // libera quando o mais antigo sai da janela
    assert.equal(d.retryAfterMs, Math.min(...rings) + RING_BURST_WINDOW_MS - NOW);
  }
});

test("rajada: 4 toques na janela ainda deixam o 5o passar; toques fora da janela nao contam", () => {
  const nine = Array.from({ length: RING_BURST_MAX - 1 }, (_, i) => NOW - (i + 1) * 61_000);
  assert.deepEqual(deny({ recentRingsMs: nine }), { ok: true });
  const old = Array.from({ length: 30 }, (_, i) => NOW - RING_BURST_WINDOW_MS - (i + 1) * 61_000);
  assert.deepEqual(deny({ recentRingsMs: old }), { ok: true });
});

test("retryAfterSeconds arredonda para cima e nunca devolve 0", () => {
  assert.equal(retryAfterSeconds(1), 1);
  assert.equal(retryAfterSeconds(40_001), 41);
  assert.equal(retryAfterSeconds(0), 1);
  assert.equal(retryAfterSeconds(undefined), 1);
});

test("ringViewStatus: pendente vira 'sem resposta' so depois do prazo", () => {
  const mk = (status: number, result: string | null, age: number) =>
    ringViewStatus({ status, result, createdAtMs: NOW - age, nowMs: NOW });
  assert.equal(mk(RING_STATUS.pending, null, 5_000), "pending");
  assert.equal(mk(RING_STATUS.pending, null, RING_NO_RESPONSE_MS), "no_response");
  assert.equal(mk(RING_STATUS.rang, "playing", 5_000), "rang");
  assert.equal(mk(RING_STATUS.rang, "silenced", 5_000), "silenced");
  assert.equal(mk(RING_STATUS.failed, "failed", 5_000), "failed");
  assert.equal(mk(RING_STATUS.failed, "expired", 5_000), "expired");
});

test("statusForAck: tocou/silenciado = rang; falha/expirou = failed; dismissed nao muda o estado", () => {
  assert.equal(statusForAck("playing"), RING_STATUS.rang);
  assert.equal(statusForAck("silenced"), RING_STATUS.rang);
  assert.equal(statusForAck("failed"), RING_STATUS.failed);
  assert.equal(statusForAck("expired"), RING_STATUS.failed);
  assert.equal(statusForAck("dismissed"), null);
});
