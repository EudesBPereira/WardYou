import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_DAYS, computeTaskScore, isTaskDueOn, nextDueDayIndex, normalizeRecurrence } from "./taskRules.js";

// 15:00Z = 12:00 em America/Sao_Paulo (UTC-3): longe da virada do dia.
const at = (iso: string, hhZ = "15:00:00") => new Date(`${iso}T${hhZ}Z`);
const MON = 1 << 0;
const TUE = 1 << 1;
const WED = 1 << 2;
const FRI = 1 << 4;
const SUN = 1 << 6;

test("normalizeRecurrence: nao recorrente zera os dias; recorrente sem dias vira todo dia", () => {
  assert.deepEqual(normalizeRecurrence(false, 5), { isRecurring: false, recurringDays: 0 });
  assert.deepEqual(normalizeRecurrence(undefined, undefined), { isRecurring: false, recurringDays: 0 });
  assert.deepEqual(normalizeRecurrence(true, 0), { isRecurring: true, recurringDays: ALL_DAYS });
  assert.deepEqual(normalizeRecurrence(true, MON | WED), { isRecurring: true, recurringDays: MON | WED });
  assert.equal(normalizeRecurrence(true, 0xffff).recurringDays, ALL_DAYS);
});

test("isTaskDueOn: respeita o bitmask (bit0 = seg) e o legado 0 = todo dia", () => {
  assert.equal(isTaskDueOn(false, 0, SUN), true);
  assert.equal(isTaskDueOn(true, 0, SUN), true);
  assert.equal(isTaskDueOn(true, MON | WED, MON), true);
  assert.equal(isTaskDueOn(true, MON | WED, TUE), false);
  assert.equal(isTaskDueOn(true, ALL_DAYS, SUN), true);
});

test("nextDueDayIndex: proximo dia marcado, com virada de semana", () => {
  assert.equal(nextDueDayIndex(true, MON | WED, TUE), 2); // ter -> qua
  assert.equal(nextDueDayIndex(true, MON | WED, WED), null); // vale hoje
  assert.equal(nextDueDayIndex(true, MON, FRI), 0); // sex -> seg (vira a semana)
  assert.equal(nextDueDayIndex(true, FRI, FRI), null);
  assert.equal(nextDueDayIndex(false, 0, SUN), null);
});

test("score: soma hoje e semana pelo dia LOCAL, nao pelo UTC", () => {
  // Quarta 2026-03-04 12:00 local. 01:00Z de 03-04 ainda e terça 22:00 local.
  const now = at("2026-03-04");
  const score = computeTaskScore(
    [
      { at: at("2026-03-04"), minutes: 10 }, // hoje
      { at: new Date("2026-03-04T01:00:00Z"), minutes: 5 }, // terca 22h local (semana, nao hoje)
      { at: at("2026-03-02"), minutes: 15 }, // segunda (semana)
      { at: at("2026-03-01"), minutes: 30 }, // domingo anterior (fora da semana)
    ],
    now,
  );
  assert.equal(score.todayMinutes, 10);
  assert.equal(score.weekMinutes, 30);
  assert.equal(score.doneToday, true);
});

test("score: sequencia conta dias consecutivos terminando hoje", () => {
  const now = at("2026-03-04");
  const s = computeTaskScore(
    [
      { at: at("2026-03-04"), minutes: 10 },
      { at: at("2026-03-03"), minutes: 10 },
      { at: at("2026-03-03", "18:00:00"), minutes: 10 }, // 2 no mesmo dia = 1 dia
      { at: at("2026-03-02"), minutes: 10 },
    ],
    now,
  );
  assert.equal(s.streakDays, 3);
});

test("score: hoje ainda sem tarefa NAO zera a sequencia (so ontem conta)", () => {
  const now = at("2026-03-04");
  const s = computeTaskScore([{ at: at("2026-03-03"), minutes: 10 }, { at: at("2026-03-02"), minutes: 10 }], now);
  assert.equal(s.streakDays, 2);
  assert.equal(s.doneToday, false);
  assert.equal(s.todayMinutes, 0);
});

test("score: um dia inteiro sem tarefa quebra a sequencia", () => {
  const now = at("2026-03-04");
  const s = computeTaskScore([{ at: at("2026-03-04"), minutes: 10 }, { at: at("2026-03-02"), minutes: 10 }], now);
  assert.equal(s.streakDays, 1); // 03-03 vazio quebrou
  assert.equal(s.bestStreakDays, 1);
});

test("score: ultima tarefa anteontem -> sequencia zerada", () => {
  const now = at("2026-03-04");
  const s = computeTaskScore([{ at: at("2026-03-02"), minutes: 10 }], now);
  assert.equal(s.streakDays, 0);
  assert.equal(s.bestStreakDays, 1);
});

test("score: sequencia atravessa a virada de mes (fev -> mar, ano comum)", () => {
  const now = at("2026-03-02");
  const s = computeTaskScore(
    [
      { at: at("2026-03-02"), minutes: 10 },
      { at: at("2026-03-01"), minutes: 10 },
      { at: at("2026-02-28"), minutes: 10 },
      { at: at("2026-02-27"), minutes: 10 },
    ],
    now,
  );
  assert.equal(s.streakDays, 4);
});

test("score: virada de ano e fevereiro bissexto", () => {
  const ny = computeTaskScore(
    [{ at: at("2027-01-01"), minutes: 10 }, { at: at("2026-12-31"), minutes: 10 }],
    at("2027-01-01"),
  );
  assert.equal(ny.streakDays, 2);
  const leap = computeTaskScore(
    [{ at: at("2028-03-01"), minutes: 10 }, { at: at("2028-02-29"), minutes: 10 }, { at: at("2028-02-28"), minutes: 10 }],
    at("2028-03-01"),
  );
  assert.equal(leap.streakDays, 3);
});

test("score: a semana comeca na segunda local (domingo ainda e da semana anterior)", () => {
  // Domingo 2026-03-08: semana = seg 02 .. dom 08.
  const s = computeTaskScore(
    [{ at: at("2026-03-08"), minutes: 10 }, { at: at("2026-03-02"), minutes: 10 }, { at: at("2026-03-01"), minutes: 99 }],
    at("2026-03-08"),
  );
  assert.equal(s.weekMinutes, 20);
});

test("score: sem creditos -> tudo zero; best streak historica sobrevive", () => {
  const empty = computeTaskScore([], at("2026-03-04"));
  assert.deepEqual(empty, { todayMinutes: 0, weekMinutes: 0, streakDays: 0, bestStreakDays: 0, doneToday: false });
  const s = computeTaskScore(
    [{ at: at("2026-02-01"), minutes: 5 }, { at: at("2026-02-02"), minutes: 5 }, { at: at("2026-02-03"), minutes: 5 }],
    at("2026-03-04"),
  );
  assert.equal(s.streakDays, 0);
  assert.equal(s.bestStreakDays, 3);
});
