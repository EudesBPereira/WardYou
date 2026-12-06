import { test } from "node:test";
import assert from "node:assert/strict";
import { ROLE } from "./familyService.js";
import { anonymizeAuditMetadata, deletedEmail, planFamilyAfterRemoval, type RemainingMember } from "./accountDeletionPlan.js";

const m = (memberId: string, role: number, day: number): RemainingMember => ({
  memberId,
  userId: `u-${memberId}`,
  role,
  joinedAt: new Date(2026, 0, day),
});

test("ninguem fica: a familia e apagada", () => {
  assert.deepEqual(planFamilyAfterRemoval(ROLE.admin, []), { action: "delete-family" });
});

test("quem sai nao e gestor: a familia segue como esta", () => {
  assert.deepEqual(planFamilyAfterRemoval(ROLE.child, [m("a", ROLE.admin, 1)]), { action: "keep" });
  assert.deepEqual(planFamilyAfterRemoval(ROLE.member, [m("c", ROLE.child, 1)]), { action: "keep" });
});

test("admin sai e existe outro admin: segue", () => {
  assert.deepEqual(planFamilyAfterRemoval(ROLE.admin, [m("a", ROLE.admin, 1), m("g", ROLE.guardian, 2)]), { action: "keep" });
});

test("unico admin sai: o guardian mais antigo vira admin", () => {
  const plan = planFamilyAfterRemoval(ROLE.admin, [m("g2", ROLE.guardian, 9), m("g1", ROLE.guardian, 3), m("x", ROLE.member, 1)]);
  assert.deepEqual(plan, { action: "promote", memberId: "g1", userId: "u-g1", from: ROLE.guardian });
});

test("sem guardian: o adulto (member) mais antigo vira admin", () => {
  const plan = planFamilyAfterRemoval(ROLE.admin, [m("c", ROLE.child, 1), m("b", ROLE.member, 5), m("a", ROLE.member, 2)]);
  assert.deepEqual(plan, { action: "promote", memberId: "a", userId: "u-a", from: ROLE.member });
});

test("so criancas sobrando: BLOQUEIA, nunca deixa crianca sem adulto", () => {
  assert.deepEqual(planFamilyAfterRemoval(ROLE.admin, [m("c", ROLE.child, 1), m("e", ROLE.elder, 2)]), {
    action: "block",
    code: "CHILDREN_WITHOUT_GUARDIAN",
  });
});

test("so idosos/dependentes sobrando: a familia e encerrada", () => {
  assert.deepEqual(planFamilyAfterRemoval(ROLE.admin, [m("e", ROLE.elder, 1), m("d", ROLE.dependent, 2)]), { action: "dissolve" });
});

test("guardian sai e nao ha admin: tambem exige sucessor", () => {
  assert.deepEqual(planFamilyAfterRemoval(ROLE.guardian, [m("c", ROLE.child, 1)]), {
    action: "block",
    code: "CHILDREN_WITHOUT_GUARDIAN",
  });
});

test("anonimizacao da auditoria: so ip/port/forwardedFor/sosId sobrevivem", () => {
  assert.deepEqual(
    anonymizeAuditMetadata({ ip: "1.2.3.4", port: null, deviceName: "Moto", email: "a@b.c", note: "x", sosId: "s1" }),
    { ip: "1.2.3.4", port: null, sosId: "s1" },
  );
  assert.equal(anonymizeAuditMetadata({ email: "a@b.c" }), null);
  assert.equal(anonymizeAuditMetadata(["x"]), null);
  assert.equal(anonymizeAuditMetadata(null), null);
});

test("e-mail sentinela nao colide e usa dominio reservado", () => {
  assert.equal(deletedEmail("abc"), "deleted-abc@deleted.wardyou.invalid");
});
