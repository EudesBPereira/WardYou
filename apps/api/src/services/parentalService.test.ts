import { test } from "node:test";
import assert from "node:assert/strict";
import { isTaskAlreadyCredited, normalizeDomain } from "./parentalService.js";

// Regression coverage for bug de campo #1 (2026-09-11): a non-recurring task
// kept showing "Concluí!" after being approved. The child resubmitted it, the
// guardian approved again, and each round-trip minted another RewardMinutes
// extra-time grant — a 15min task turned into +30min, +45min... of real
// screen time with no guardrail. `isTaskAlreadyCredited` is the pure decision
// `submitCompletion` now consults before allowing a new completion row.

test("non-recurring task with no prior approval is payable", () => {
  assert.equal(isTaskAlreadyCredited(false, []), false);
});

test("non-recurring task already approved once blocks forever (the field bug)", () => {
  const approvedAt = new Date("2026-09-10T12:00:00Z");
  assert.equal(isTaskAlreadyCredited(false, [approvedAt]), true);
});

test("non-recurring task blocks even long after the original approval", () => {
  const approvedLastMonth = new Date("2026-08-01T12:00:00Z");
  const now = new Date("2026-09-11T15:00:00Z");
  assert.equal(isTaskAlreadyCredited(false, [approvedLastMonth], now), true);
});

test("recurring task with no prior approval is payable", () => {
  assert.equal(isTaskAlreadyCredited(true, []), false);
});

test("recurring task already approved earlier the same local day blocks a second credit", () => {
  // America/Sao_Paulo is UTC-3, so 13:00 UTC is 10:00 local.
  const approvedThisMorning = new Date("2026-09-11T13:00:00Z");
  const now = new Date("2026-09-11T20:00:00Z"); // 17:00 local, same day
  assert.equal(isTaskAlreadyCredited(true, [approvedThisMorning], now, "America/Sao_Paulo"), true);
});

test("recurring task approved yesterday is payable again today", () => {
  const approvedYesterday = new Date("2026-09-10T13:00:00Z"); // 10:00 local on the 10th
  const now = new Date("2026-09-11T13:00:00Z"); // 10:00 local on the 11th
  assert.equal(isTaskAlreadyCredited(true, [approvedYesterday], now, "America/Sao_Paulo"), false);
});

// Regression coverage for bug de campo #8 (2026-09-11): the blocked-websites
// list accepted "qatestblock. com" (a stray internal space) and stored it
// verbatim — a rule that can never match a real hostname, so the site stayed
// reachable while the guardian believed it was blocked.

test("normalizeDomain strips an internal space around a dot", () => {
  assert.equal(normalizeDomain("qatestblock. com"), "qatestblock.com");
});

test("normalizeDomain strips scheme, path and www", () => {
  assert.equal(normalizeDomain("https://www.Example.com/path?x=1"), "example.com");
});

test("normalizeDomain rejects a single-label non-hostname", () => {
  assert.equal(normalizeDomain("not a domain"), null);
});

test("normalizeDomain rejects an empty string", () => {
  assert.equal(normalizeDomain(""), null);
});

test("normalizeDomain accepts a plain hostname unchanged (case-folded)", () => {
  assert.equal(normalizeDomain("Sub.Example.CO"), "sub.example.co");
});

test("recorrente: o dia e o LOCAL (Brasilia), inclusive entre 21h e meia-noite", () => {
  // 21h40 em Brasilia = 00h40Z do dia seguinte.
  const now = new Date("2026-12-22T00:40:00Z");
  // Aprovada as 21h10 local (00h10Z): mesmo dia local -> ja paga.
  assert.equal(isTaskAlreadyCredited(true, [new Date("2026-12-22T00:10:00Z")], now, "America/Sao_Paulo"), true);
  // Aprovada as 08h local do mesmo dia (11h00Z do dia 21): ja paga.
  assert.equal(isTaskAlreadyCredited(true, [new Date("2026-12-21T11:00:00Z")], now, "America/Sao_Paulo"), true);
  // Aprovada as 23h local do dia ANTERIOR (02h00Z do dia 21): pode concluir de novo hoje.
  assert.equal(isTaskAlreadyCredited(true, [new Date("2026-12-21T02:00:00Z")], now, "America/Sao_Paulo"), false);
  // De manha (10h local = 13h00Z do dia 22), a aprovacao das 21h10 de ontem nao bloqueia.
  assert.equal(isTaskAlreadyCredited(true, [new Date("2026-12-22T00:10:00Z")], new Date("2026-12-22T13:00:00Z"), "America/Sao_Paulo"), false);
});

test("recorrente: o dia local e o da CRIANCA (Lisboa x Sao Paulo)", () => {
  // Aprovada 2026-12-21T22:00Z; agora 2026-12-22T01:00Z.
  // Lisboa: aprovada 21 22:00, agora 22 01:00 -> dias diferentes -> pagavel de novo.
  // Sao Paulo: aprovada 21 19:00, agora 21 22:00 -> mesmo dia -> ja paga.
  const approved = [new Date("2026-12-21T22:00:00Z")];
  const now = new Date("2026-12-22T01:00:00Z");
  assert.equal(isTaskAlreadyCredited(true, approved, now, "Europe/Lisbon"), false);
  assert.equal(isTaskAlreadyCredited(true, approved, now, "America/Sao_Paulo"), true);
});
