import test from "node:test";
import assert from "node:assert/strict";
import { encodeCategory } from "./appCategory.js";
import { hasReportedBefore, pickStaleRules, type StoredRule } from "./installedApps.js";

const now = new Date("2026-12-21T12:00:00Z");
const rule = (pkg: string, over: Partial<StoredRule> = {}): StoredRule => ({
  Id: pkg,
  AppPackageName: pkg,
  AppCategory: "Other",
  IsBlocked: false,
  DailyLimitMinutes: null,
  IsEmergencyAllowed: false,
  IsWhitelisted: false,
  ...over,
});
const base = ["a", "b", "c", "d", "e", "f", "g", "h"].map((p) => rule(p));
const all = base.map((r) => r.AppPackageName);
const opts = { phonesInUse: 1, isInternal: (p: string) => p.startsWith("__wardyou."), now };
const ids = (rows: StoredRule[]) => rows.map((r) => r.Id);

test("app que o aparelho deixou de reportar sai", () => {
  assert.deepEqual(ids(pickStaleRules([...base, rule("teclado")], all, opts)), ["teclado"]);
});

test("app reportado fica, sem diferenciar maiusculas", () => {
  assert.deepEqual(pickStaleRules([...base, rule("Com.App")], [...all, "com.app"], opts), []);
});

test("qualquer decisao do responsavel preserva a linha", () => {
  const decided = [
    rule("bloq", { IsBlocked: true }),
    rule("lim", { DailyLimitMinutes: 0 }),
    rule("emerg", { IsEmergencyAllowed: true }),
    rule("wl", { IsWhitelisted: true }),
    rule("temp", { AppCategory: encodeCategory("Games", new Date(now.getTime() + 60_000)) }),
  ];
  assert.deepEqual(pickStaleRules([...base, ...decided], all, opts), []);
});

test("liberacao temporaria ja vencida nao segura a linha", () => {
  const old = rule("temp", { AppCategory: encodeCategory("Games", new Date(now.getTime() - 60_000)) });
  assert.deepEqual(ids(pickStaleRules([...base, old], all, opts)), ["temp"]);
});

test("linha interna nunca sai", () => {
  assert.deepEqual(pickStaleRules([...base, rule("__wardyou.pause")], all, opts), []);
});

test("dois celulares em uso (ou nenhum conhecido): nao remove nada", () => {
  const rows = [...base, rule("x")];
  assert.deepEqual(pickStaleRules(rows, all, { ...opts, phonesInUse: 2 }), []);
  assert.deepEqual(pickStaleRules(rows, all, { ...opts, phonesInUse: 0 }), []);
});

test("lista vazia ou faltando mais da metade parece parcial: nao remove nada", () => {
  assert.deepEqual(pickStaleRules(base, [], opts), []);
  assert.deepEqual(pickStaleRules(base, ["a", "b", "c"], opts), []);
  assert.equal(pickStaleRules(base, ["a", "b", "c", "d"], opts).length, 4);
});

test("primeiro relatorio x relatorio seguinte, mesmo com tudo carimbado pelo responsavel", () => {
  const by = (who: string, pkgs: string[]) => pkgs.map((p) => ({ AppPackageName: p, UpdatedByUserId: who }));
  assert.equal(hasReportedBefore([], ["a", "b"], "filho"), false);
  assert.equal(hasReportedBefore(by("pai", ["a"]), all, "filho"), false); // digitado a mao antes do 1o relatorio
  assert.equal(hasReportedBefore(by("filho", ["a"]), all, "filho"), true);
  assert.equal(hasReportedBefore(by("pai", all), [...all, "novo"], "filho"), true); // responsavel salvou a tela
});
