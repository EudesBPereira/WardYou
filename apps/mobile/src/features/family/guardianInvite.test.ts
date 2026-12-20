import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldOfferGuardianInvite } from "./guardianInvite.ts";

const base = { appProfile: "guardian", activeRoles: ["admin", "child"], dismissed: false };

test("unico responsavel com uma crianca: oferece", () => {
  assert.equal(shouldOfferGuardianInvite(base), true);
});

test("sem crianca: nao oferece", () => {
  assert.equal(shouldOfferGuardianInvite({ ...base, activeRoles: ["admin", "elder"] }), false);
});

test("ja ha outro responsavel: nao oferece", () => {
  assert.equal(shouldOfferGuardianInvite({ ...base, activeRoles: ["admin", "guardian", "child"] }), false);
});

test("dispensado: nao oferece", () => {
  assert.equal(shouldOfferGuardianInvite({ ...base, dismissed: true }), false);
});

test("quem nao e responsavel nunca ve", () => {
  assert.equal(shouldOfferGuardianInvite({ ...base, appProfile: "child" }), false);
  assert.equal(shouldOfferGuardianInvite({ ...base, appProfile: "member" }), false);
});
