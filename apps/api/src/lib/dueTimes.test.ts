import test from "node:test";
import assert from "node:assert/strict";
import { dueDoses, isWithinCatchUp, localMinutesBetween } from "./dueTimes.js";

const SP = "America/Sao_Paulo";
// 2026-12-21 e segunda-feira; 13:00Z = 10:00 em Sao Paulo.
const at = (iso: string) => new Date(iso);
const med = (over = {}) => ({ Id: "m", Times: "10:01, 20:00", DaysOfWeek: 0, CreatedAt: at("2026-12-01T00:00:00Z"), ...over });

test("minuto pulado pelo atraso do timer ainda dispara", () => {
  const minutes = localMinutesBetween(at("2026-12-21T13:00:59.950Z"), at("2026-12-21T13:02:00.010Z"), SP);
  assert.deepEqual(minutes.map((m) => m.hhmm), ["10:01", "10:02"]);
  assert.deepEqual(dueDoses([med()], minutes).map((d) => d.hhmm), ["10:01"]);
});

test("voltas seguidas nao repetem nem perdem minuto", () => {
  const a = localMinutesBetween(at("2026-12-21T13:00:10Z"), at("2026-12-21T13:01:10Z"), SP);
  const b = localMinutesBetween(at("2026-12-21T13:01:10Z"), at("2026-12-21T13:02:10Z"), SP);
  assert.deepEqual([...a, ...b].map((m) => m.hhmm), ["10:01", "10:02"]);
});

test("dia da semana: 0 = todos; mascara respeitada", () => {
  const minutes = localMinutesBetween(at("2026-12-21T13:00:00Z"), at("2026-12-21T13:01:00Z"), SP);
  assert.equal(dueDoses([med({ DaysOfWeek: 1 })], minutes).length, 1); // segunda
  assert.equal(dueDoses([med({ DaysOfWeek: 2 })], minutes).length, 0); // terca
});

test("lembrete criado depois do horario nao dispara retroativo", () => {
  const minutes = localMinutesBetween(at("2026-12-21T12:55:00Z"), at("2026-12-21T13:05:00Z"), SP);
  assert.equal(dueDoses([med({ CreatedAt: at("2026-12-21T13:04:00Z") })], minutes).length, 0);
  assert.equal(dueDoses([med({ CreatedAt: at("2026-12-21T13:01:30Z") })], minutes).length, 1); // no proprio minuto
});

test("virada do dia usa a data local", () => {
  const minutes = localMinutesBetween(at("2026-12-22T02:59:00Z"), at("2026-12-22T03:00:00Z"), SP);
  assert.deepEqual(minutes.map((m) => [m.date, m.hhmm]), [["2026-12-22", "00:00"]]);
});

test("janela de recuperacao do check-in", () => {
  assert.equal(isWithinCatchUp("09:00", "09:00", 60), true);
  assert.equal(isWithinCatchUp("09:59", "09:00", 60), true);
  assert.equal(isWithinCatchUp("10:00", "09:00", 60), false);
  assert.equal(isWithinCatchUp("08:59", "09:00", 60), false);
});

test("remedio das 08:00 toca no horario LOCAL de cada fuso (Lisboa x Sao Paulo)", () => {
  // 11:00Z = 08:00 em Sao Paulo (UTC-3), 11:00 em Lisboa (UTC+0, inverno).
  const m = med({ Times: "08:00" });
  const span = [at("2026-12-21T10:59:30Z"), at("2026-12-21T11:00:30Z")] as const;
  assert.equal(dueDoses([m], localMinutesBetween(...span, "America/Sao_Paulo")).length, 1);
  assert.equal(dueDoses([m], localMinutesBetween(...span, "Europe/Lisbon")).length, 0);
  // Em Lisboa o mesmo "08:00" e as 08:00Z.
  assert.equal(
    dueDoses([m], localMinutesBetween(at("2026-12-21T07:59:30Z"), at("2026-12-21T08:00:30Z"), "Europe/Lisbon")).length,
    1,
  );
});

test("virada do dia do idoso em Paris (verao): meia-noite local = 22:00Z", () => {
  const minutes = localMinutesBetween(at("2026-06-15T21:59:00Z"), at("2026-06-15T22:00:00Z"), "Europe/Paris");
  assert.deepEqual(minutes.map((m) => [m.date, m.hhmm]), [["2026-06-16", "00:00"]]);
});

test("dose cruzando a virada do horario de verao europeu nao pula nem repete (2026-03-29)", () => {
  // Lisboa: 00:59 WET -> 02:00 WEST. As horas locais caminham 00:59, 02:00 (01:xx nao existe).
  const minutes = localMinutesBetween(at("2026-03-29T00:58:00Z"), at("2026-03-29T01:01:00Z"), "Europe/Lisbon");
  assert.deepEqual(minutes.map((m) => m.hhmm), ["00:59", "02:00", "02:01"]);
});
