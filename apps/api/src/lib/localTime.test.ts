import test from "node:test";
import assert from "node:assert/strict";
import { localDayStartUtc } from "./localTime.js";

// America/Sao_Paulo (UTC-3), sempre explicito: o padrao do servidor e UTC.
test("localDayStartUtc: extra time granted last night does not count today", () => {
  const start = localDayStartUtc(new Date("2026-12-21T16:50:00Z"), "America/Sao_Paulo"); // 13:50 local
  assert.equal(start.toISOString(), "2026-12-21T03:00:00.000Z");
  // 21:48 of the 20th: 00:48Z of the 21st, which a UTC "today" accepted.
  assert.ok(new Date("2026-12-21T00:48:34Z") < start);
});

test("localDayStartUtc: late evening still belongs to the same local day", () => {
  const start = localDayStartUtc(new Date("2026-12-21T01:30:00Z"), "America/Sao_Paulo"); // 22:30 of the 20th
  assert.equal(start.toISOString(), "2026-12-20T03:00:00.000Z");
});

import { localParts, isValidTimeZone, resolveTimeZone, DEFAULT_TZ } from "./localTime.js";

const LISBON = "Europe/Lisbon";
const SAO_PAULO = "America/Sao_Paulo";

test("fallback: sem fuso (ou fuso invalido) usa DEFAULT_TZ", () => {
  const now = new Date("2026-12-21T16:50:00Z");
  assert.equal(resolveTimeZone(undefined), DEFAULT_TZ);
  assert.equal(resolveTimeZone(null), DEFAULT_TZ);
  assert.equal(resolveTimeZone("Not/AZone"), DEFAULT_TZ);
  assert.deepEqual(localParts(now, "Not/AZone"), localParts(now));
  assert.equal(localDayStartUtc(now, undefined).getTime(), localDayStartUtc(now).getTime());
});

test("sem ELDER_TZ o padrao e neutro (UTC), nao o fuso de um pais", { skip: !!process.env.ELDER_TZ }, () => {
  assert.equal(DEFAULT_TZ, "UTC");
});

test("isValidTimeZone: so nomes IANA reais", () => {
  assert.equal(isValidTimeZone("Europe/Lisbon"), true);
  assert.equal(isValidTimeZone("UTC"), true);
  assert.equal(isValidTimeZone("Mars/Olympus"), false);
  assert.equal(isValidTimeZone(""), false);
  assert.equal(isValidTimeZone(42), false);
});

test("Lisboa x Sao Paulo: mesma hora UTC, dias locais diferentes", () => {
  // 2026-12-21T02:30Z: Lisboa (UTC+0) ja e 02:30 do dia 21; Sao Paulo (UTC-3) ainda e 23:30 do dia 20.
  const now = new Date("2026-12-21T02:30:00Z");
  assert.equal(localParts(now, LISBON).date, "2026-12-21");
  assert.equal(localParts(now, LISBON).hhmm, "02:30");
  assert.equal(localParts(now, SAO_PAULO).date, "2026-12-20");
  assert.equal(localParts(now, SAO_PAULO).hhmm, "23:30");
  assert.equal(localDayStartUtc(now, LISBON).toISOString(), "2026-12-21T00:00:00.000Z");
  assert.equal(localDayStartUtc(now, SAO_PAULO).toISOString(), "2026-12-20T03:00:00.000Z");
});

test("Europa, horario de verao (inicio, 2026-03-29): o dia local tem 23 h e comeca no offset ANTIGO", () => {
  // Lisboa pula 01:00Z: meia-noite local do dia 29 ainda e UTC+0.
  const afternoon = new Date("2026-03-29T12:00:00Z"); // 13:00 local (WEST)
  assert.equal(localParts(afternoon, LISBON).hhmm, "13:00");
  assert.equal(localDayStartUtc(afternoon, LISBON).toISOString(), "2026-03-29T00:00:00.000Z");
  // O dia seguinte comeca em UTC+1.
  assert.equal(localDayStartUtc(new Date("2026-03-30T12:00:00Z"), LISBON).toISOString(), "2026-03-29T23:00:00.000Z");
});

test("Europa, fim do horario de verao (2026-10-25): o dia local tem 25 h e comeca no offset NOVO-ANTIGO", () => {
  // Meia-noite local do dia 25 ainda e UTC+1 (23:00Z do dia 24); a tarde ja e UTC+0.
  const afternoon = new Date("2026-10-25T12:00:00Z"); // 12:00 local (WET)
  assert.equal(localParts(afternoon, LISBON).hhmm, "12:00");
  assert.equal(localDayStartUtc(afternoon, LISBON).toISOString(), "2026-10-24T23:00:00.000Z");
  // "agora - tempo decorrido" (a conta antiga) erraria em 1 h: 12 h antes = 00:00Z.
  assert.notEqual(afternoon.getTime() - 12 * 3_600_000, localDayStartUtc(afternoon, LISBON).getTime());
});

test("Paris e Lisboa divergem 1 h no mesmo instante (lembrete de remedio)", () => {
  const now = new Date("2026-06-15T08:00:00Z");
  assert.equal(localParts(now, "Europe/Paris").hhmm, "10:00");
  assert.equal(localParts(now, LISBON).hhmm, "09:00");
});

test("fuso com offset de 30/45 min e a virada do dia", () => {
  assert.equal(localParts(new Date("2026-12-21T18:30:00Z"), "Asia/Kolkata").hhmm, "00:00");
  assert.equal(localDayStartUtc(new Date("2026-12-21T20:00:00Z"), "Asia/Kolkata").toISOString(), "2026-12-21T18:30:00.000Z");
});
