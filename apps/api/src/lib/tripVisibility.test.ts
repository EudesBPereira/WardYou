import { test } from "node:test";
import assert from "node:assert/strict";
import { canViewTripLocation, isTripLive } from "./tripVisibility.js";

const NOW = new Date("2026-12-11T15:00:00Z");
const live = { CreatedByUserId: "org", AllowMembersToSeeEachOther: true, IsActive: true, StartsAt: new Date("2026-12-11T12:00:00Z"), EndsAt: new Date("2026-12-11T18:00:00Z") };

test("viagem em andamento: membro que compartilha e visivel aos outros", () => {
  assert.equal(canViewTripLocation(live, { UserId: "ana", ShareLiveLocation: true }, "bia", NOW), true);
});

test("membro que NAO compartilha nao e visivel (nem ao organizador)", () => {
  assert.equal(canViewTripLocation(live, { UserId: "ana", ShareLiveLocation: false }, "org", NOW), false);
});

test("viagem que nao deixa membros se verem: so o organizador ve", () => {
  const t = { ...live, AllowMembersToSeeEachOther: false };
  assert.equal(canViewTripLocation(t, { UserId: "ana", ShareLiveLocation: true }, "bia", NOW), false);
  assert.equal(canViewTripLocation(t, { UserId: "ana", ShareLiveLocation: true }, "org", NOW), true);
});

test("viagem ENCERRADA pelo organizador: ninguem ve a posicao dos outros", () => {
  const t = { ...live, IsActive: false };
  assert.equal(canViewTripLocation(t, { UserId: "ana", ShareLiveLocation: true }, "bia", NOW), false);
  assert.equal(canViewTripLocation(t, { UserId: "ana", ShareLiveLocation: true }, "org", NOW), false);
});

test("viagem VENCIDA (EndsAt no passado, ainda marcada ativa): ninguem ve", () => {
  const t = { ...live, EndsAt: new Date("2026-12-11T14:00:00Z") };
  assert.equal(isTripLive(t, NOW), false);
  assert.equal(canViewTripLocation(t, { UserId: "ana", ShareLiveLocation: true }, "org", NOW), false);
});

test("viagem marcada para DEPOIS: ninguem ve a posicao dos outros antes do inicio", () => {
  const t = { ...live, StartsAt: new Date("2026-12-11T15:00:01Z") };
  assert.equal(isTripLive(t, NOW), false);
  assert.equal(canViewTripLocation(t, { UserId: "ana", ShareLiveLocation: true }, "org", NOW), false);
  assert.equal(isTripLive({ ...t, StartsAt: NOW }, NOW), true);
});

test("o proprio viajante sempre ve a propria posicao, mesmo depois do fim", () => {
  const t = { ...live, IsActive: false };
  assert.equal(canViewTripLocation(t, { UserId: "ana", ShareLiveLocation: false }, "ana", NOW), true);
});
