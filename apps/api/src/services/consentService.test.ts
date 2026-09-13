import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveSosOptIns, decideConsent, CONSENT_TYPE } from "./consentService.js";

// Regression coverage for the finding of 2026-09-11: "Receber SOS" (SosReceive)
// is the one consent type in this file that must default to GRANTED, not
// denied, when a user has never touched it — the opposite of every other
// consent here (LocationSharing, BatteryStatus, ...). resolveSosOptIns is the
// pure decision whoReceivesFamilySos delegates to; this is what stands between
// "nobody ever opened the consent screen" and a silent SOS.

function row(userId: string, isActive: boolean, grantedAt: string) {
  return { UserId: userId, IsActive: isActive, GrantedAt: new Date(grantedAt) };
}

test("a user with no SosReceive row at all defaults to opted in", () => {
  const result = resolveSosOptIns(["alice"], []);
  assert.equal(result.has("alice"), true);
});

test("a user with only an active accept row is opted in", () => {
  const rows = [row("alice", true, "2026-09-01T00:00:00Z")];
  assert.equal(resolveSosOptIns(["alice"], rows).has("alice"), true);
});

test("a user whose latest row is an explicit revoke is opted out", () => {
  const rows = [row("alice", false, "2026-09-01T00:00:00Z")];
  assert.equal(resolveSosOptIns(["alice"], rows).has("alice"), false);
});

test("only the LATEST row counts: accept after a prior revoke opts back in", () => {
  const rows = [
    row("alice", false, "2026-09-01T00:00:00Z"), // revoked first
    row("alice", true, "2026-09-05T00:00:00Z"), // then re-accepted, later
  ];
  assert.equal(resolveSosOptIns(["alice"], rows).has("alice"), true);
});

test("only the LATEST row counts: revoke after a prior accept opts back out", () => {
  const rows = [
    row("alice", true, "2026-09-01T00:00:00Z"),
    row("alice", false, "2026-09-05T00:00:00Z"), // later revoke wins
  ];
  assert.equal(resolveSosOptIns(["alice"], rows).has("alice"), false);
});

test("row order in the input doesn't matter — sorted by GrantedAt internally", () => {
  const rows = [
    row("alice", true, "2026-09-05T00:00:00Z"), // latest, listed first here
    row("alice", false, "2026-09-01T00:00:00Z"),
  ];
  assert.equal(resolveSosOptIns(["alice"], rows).has("alice"), true);
});

test("resolves independently per user in a batch, absent users still default on", () => {
  const rows = [row("bob", false, "2026-09-01T00:00:00Z")];
  const result = resolveSosOptIns(["alice", "bob", "carol"], rows);
  assert.equal(result.has("alice"), true); // no row → default on
  assert.equal(result.has("bob"), false); // explicit revoke → off
  assert.equal(result.has("carol"), true); // no row → default on
});

test("empty candidate list returns an empty set", () => {
  assert.deepEqual(resolveSosOptIns([], []), new Set());
});

// --- decideConsent: default-on vs revogacao explicita -------------------
// Adicionado em 2026-09-13, quando LocationSharing virou default-ON por
// decisao do fundador ("a localizacao fica disponivel o tempo todo, a nao ser
// que o proprio membro desative").

const AGORA = new Date("2026-09-13T12:00:00Z");
const LOCATION = CONSENT_TYPE.LocationSharing;
const DATA_ACCESS = CONSENT_TYPE.DataAccess; // nao e default-on

test("sem nenhuma linha, um tipo default-on vale como concedido", () => {
  assert.equal(decideConsent([], LOCATION, AGORA), true);
});

test("sem nenhuma linha, um tipo que NAO e default-on segue negado", () => {
  assert.equal(decideConsent([], DATA_ACCESS, AGORA), false);
});

// O caso que torna o default-on seguro: desligar precisa desligar de verdade.
test("revogacao explicita vence o default-on", () => {
  assert.equal(decideConsent([{ IsActive: false, AllowedFromHour: null, AllowedToHour: null }], LOCATION, AGORA), false);
});

test("uma linha ativa concede, mesmo em tipo nao default-on", () => {
  assert.equal(decideConsent([{ IsActive: true, AllowedFromHour: null, AllowedToHour: null }], DATA_ACCESS, AGORA), true);
});

test("uma linha ativa vence linhas revogadas na mesma lista", () => {
  const rows = [
    { IsActive: false, AllowedFromHour: null, AllowedToHour: null },
    { IsActive: true, AllowedFromHour: null, AllowedToHour: null },
  ];
  assert.equal(decideConsent(rows, LOCATION, AGORA), true);
});

test("janela de horario e respeitada: fora dela, nao concede", () => {
  assert.equal(decideConsent([{ IsActive: true, AllowedFromHour: 20, AllowedToHour: 23 }], LOCATION, AGORA), false);
});

test("janela de horario que cruza a meia-noite", () => {
  const janela = [{ IsActive: true, AllowedFromHour: 22, AllowedToHour: 6 }];
  assert.equal(decideConsent(janela, LOCATION, AGORA), false);
  assert.equal(decideConsent(janela, LOCATION, new Date("2026-09-13T02:00:00Z")), true);
});
