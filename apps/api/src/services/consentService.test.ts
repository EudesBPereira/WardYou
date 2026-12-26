import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveSosOptIns, decideConsent, decideShareWithFamily, isTreatedAsChild, CONSENT_TYPE } from "./consentService.js";
import { childRoleBlockedByAge } from "./familyService.js";
import { ROLE } from "./familyRoles.js";
import { decodeInviteRole, inviteRolePrefix, ROLE_INVITE_CODE_LENGTH } from "../lib/inviteRole.js";
import { isMinorByBirthYear } from "../lib/declaredAge.js";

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

test("sem nenhuma linha, um tipo default-on (SosReceive) vale como concedido", () => {
  assert.equal(decideConsent([], CONSENT_TYPE.SosReceive, AGORA), true);
});

// D4 (2026-12-06): LocationSharing deixou de ser default-on. Adulto liga por escolha.
test("sem nenhuma linha, LocationSharing NAO vale como concedido (opt-in)", () => {
  assert.equal(decideConsent([], LOCATION, AGORA), false);
});

test("HealthData tambem e opt-in: sem linha, negado", () => {
  assert.equal(decideConsent([], CONSENT_TYPE.HealthData, AGORA), false);
});

test("sem nenhuma linha, um tipo que NAO e default-on segue negado", () => {
  assert.equal(decideConsent([], DATA_ACCESS, AGORA), false);
});

// O caso que torna o default-on seguro: desligar precisa desligar de verdade.
test("revogacao explicita vence o default-on", () => {
  assert.equal(decideConsent([{ IsActive: false, AllowedFromHour: null, AllowedToHour: null }], CONSENT_TYPE.SosReceive, AGORA), false);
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

// --- decideShareWithFamily (D4): quem pode ver a localizacao de quem -------

test("adulto sem consentimento proprio: ninguem ve, mesmo com consentimento familiar gravado", () => {
  for (const role of [ROLE.admin, ROLE.guardian, ROLE.member, ROLE.elder]) {
    assert.equal(decideShareWithFamily({ targetRole: role, userConsent: false, familyConsent: true }), false, String(role));
  }
});

test("adulto com consentimento proprio: visivel", () => {
  assert.equal(decideShareWithFamily({ targetRole: ROLE.member, userConsent: true, familyConsent: false }), true);
  assert.equal(decideShareWithFamily({ targetRole: ROLE.elder, userConsent: true, familyConsent: false }), true);
});

test("adulto que revogou (userConsent=false) some para todos, familia nao reabre", () => {
  assert.equal(decideShareWithFamily({ targetRole: ROLE.guardian, userConsent: false, familyConsent: true }), false);
});

test("crianca: consentimento parental (familia) basta", () => {
  assert.equal(decideShareWithFamily({ targetRole: ROLE.child, userConsent: false, familyConsent: true }), true);
});

test("crianca: consentimento proprio tambem vale; nenhum dos dois, nao", () => {
  assert.equal(decideShareWithFamily({ targetRole: ROLE.child, userConsent: true, familyConsent: false }), true);
  assert.equal(decideShareWithFamily({ targetRole: ROLE.child, userConsent: false, familyConsent: false }), false);
});

test("quem nao e membro ativo (papel null) nunca e exposto", () => {
  assert.equal(decideShareWithFamily({ targetRole: null, userConsent: true, familyConsent: true }), false);
});

// --- politica de stalkerware da Play: so MENOR pode ser acompanhado por responsavel ---

const HOJE = new Date("2026-12-11T12:00:00Z");

test("isTreatedAsChild: papel crianca + menor declarado (ou sem declaracao) = crianca", () => {
  assert.equal(isTreatedAsChild(ROLE.child, 2015, HOJE), true);
  assert.equal(isTreatedAsChild(ROLE.child, null, HOJE), true);
});

test("isTreatedAsChild: papel crianca mas declarou 18+ => adulto (regra de adulto)", () => {
  assert.equal(isTreatedAsChild(ROLE.child, 2008, HOJE), false);
  assert.equal(isTreatedAsChild(ROLE.child, 1985, HOJE), false);
});

test("isTreatedAsChild: nenhum papel de adulto vira crianca, mesmo com ano de menor", () => {
  for (const role of [ROLE.admin, ROLE.guardian, ROLE.member, ROLE.elder, ROLE.dependent]) {
    assert.equal(isTreatedAsChild(role, 2015, HOJE), false, String(role));
  }
  assert.equal(isTreatedAsChild(null, 2015, HOJE), false);
});

test("crianca que fez 18+: consentimento parental deixa de valer, so o proprio", () => {
  const base = { targetRole: ROLE.child, userConsent: false, familyConsent: true, now: HOJE };
  assert.equal(decideShareWithFamily({ ...base, targetBirthYear: 2015 }), true);
  assert.equal(decideShareWithFamily({ ...base, targetBirthYear: 2005 }), false);
  assert.equal(decideShareWithFamily({ ...base, targetBirthYear: 2005, userConsent: true }), true);
});

test("papel crianca so e atribuivel a quem declarou ser menor (sem declaracao tambem e recusado)", () => {
  assert.equal(childRoleBlockedByAge(2015, HOJE), false);
  assert.equal(childRoleBlockedByAge(1985, HOJE), true);
  assert.equal(childRoleBlockedByAge(null, HOJE), true);
});

// --- convite com papel (K8) -------------------------------------------------

test("convite com papel: prefixo + 10 aleatorios decodifica o papel", () => {
  const code = inviteRolePrefix(ROLE.child) + "ABCDEFGHJK";
  assert.equal(code.length, ROLE_INVITE_CODE_LENGTH);
  assert.equal(decodeInviteRole(code), ROLE.child);
  assert.equal(decodeInviteRole("E" + "ABCDEFGHJK"), ROLE.elder);
  assert.equal(decodeInviteRole("M" + "ABCDEFGHJK"), ROLE.member);
  assert.equal(decodeInviteRole("G" + "ABCDEFGHJK"), ROLE.guardian);
});

test("convite sem papel (10 chars) e o codigo permanente (8) nao carregam papel", () => {
  assert.equal(decodeInviteRole("CABCDEFGHJ"), null);
  assert.equal(decodeInviteRole("CABCDEFG"), null);
});

test("admin nao e um papel de convite", () => {
  assert.equal(inviteRolePrefix(ROLE.admin), "");
  assert.equal(inviteRolePrefix(undefined), "");
});

// --- idade declarada (K1/K2) -----------------------------------------------

test("isMinorByBirthYear: menor de 18 pelo ano civil", () => {
  const hoje = new Date("2026-12-06T12:00:00Z");
  assert.equal(isMinorByBirthYear(2012, hoje), true);
  assert.equal(isMinorByBirthYear(2008, hoje), false); // 18 em 2026
  assert.equal(isMinorByBirthYear(1990, hoje), false);
});

test("isMinorByBirthYear: sem declaracao nao inventa idade", () => {
  assert.equal(isMinorByBirthYear(null), false);
});

test("janela de horario usa a hora LOCAL (America/Sao_Paulo), nao UTC (M-7)", () => {
  const noite = [{ IsActive: true, AllowedFromHour: 22, AllowedToHour: 23 }];
  // 01:30Z = 22:30 em Sao Paulo: dentro da janela local (em UTC seria 01h, fora).
  assert.equal(decideConsent(noite, LOCATION, new Date("2026-09-14T01:30:00Z"), "America/Sao_Paulo"), true);
  // 22:30Z = 19:30 local: fora (em UTC estaria dentro).
  assert.equal(decideConsent(noite, LOCATION, new Date("2026-09-13T22:30:00Z"), "America/Sao_Paulo"), false);
});

test("janela de compartilhamento vale na hora LOCAL do titular (Lisboa x Sao Paulo)", () => {
  const janela = [{ IsActive: true, AllowedFromHour: 8, AllowedToHour: 20 }];
  const now = new Date("2026-12-21T22:00:00Z"); // 19:00 em Sao Paulo, 22:00 em Lisboa
  assert.equal(decideConsent(janela, LOCATION, now, "America/Sao_Paulo"), true);
  assert.equal(decideConsent(janela, LOCATION, now, "Europe/Lisbon"), false);
});
