import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeCategory, decodeCategory, categoryForReport, normalizeReportedCategory, pickCategoryUpdate } from "./appCategory.js";

const now = new Date("2026-12-20T12:00:00Z");
const inOneHour = new Date(now.getTime() + 3_600_000);
const anHourAgo = new Date(now.getTime() - 3_600_000);

test("normalizeReportedCategory aceita o vocabulario e ignora o resto", () => {
  assert.equal(normalizeReportedCategory("Games"), "Games");
  assert.equal(normalizeReportedCategory(" video "), "Video");
  assert.equal(normalizeReportedCategory("Other"), null);
  assert.equal(normalizeReportedCategory("Games|until:1"), null);
  assert.equal(normalizeReportedCategory(undefined), null);
  assert.equal(normalizeReportedCategory(42), null);
});

test("regra em Other recebe a categoria reportada", () => {
  assert.equal(pickCategoryUpdate("Other", "Games", now), "Games");
});

test("categoria ja definida (do responsavel ou de relatorio anterior) nao e sobrescrita", () => {
  assert.equal(pickCategoryUpdate("Education", "Games", now), null);
  assert.equal(pickCategoryUpdate("Social", "Games", now), null);
});

test("liberacao temporaria ativa sobrevive ao preenchimento da categoria", () => {
  const raw = encodeCategory("Other", inOneHour);
  const next = pickCategoryUpdate(raw, "Video", now);
  assert.ok(next);
  const d = decodeCategory(next!);
  assert.equal(d.category, "Video");
  assert.equal(d.until?.getTime(), Math.floor(inOneHour.getTime() / 1000) * 1000);
});

test("liberacao expirada nao e ressuscitada", () => {
  const raw = encodeCategory("Other", anHourAgo);
  assert.equal(pickCategoryUpdate(raw, "Video", now), "Video");
});

test("sem categoria reportada nada muda", () => {
  assert.equal(pickCategoryUpdate("Other", null, now), null);
});

test("cabe no varchar(40) mesmo com a maior categoria + expiracao", () => {
  assert.ok(encodeCategory("Accessibility", inOneHour).length <= 40);
});

test("Mensagens/Contatos/Chrome reportados como Social sao corrigidos pelo APK novo", () => {
  assert.equal(normalizeReportedCategory("Communication"), "Communication");
  assert.equal(normalizeReportedCategory("browser"), "Browser");
  assert.equal(pickCategoryUpdate("Social", "Communication", now), "Communication");
  assert.equal(pickCategoryUpdate("Video", "Browser", now), "Browser");
  // ...mas so a partir de uma categoria de entretenimento, e preservando a liberacao ativa
  assert.equal(pickCategoryUpdate("Education", "Communication", now), null);
  assert.equal(pickCategoryUpdate("Productivity", "Browser", now), null);
  const raw = encodeCategory("Social", inOneHour);
  assert.equal(decodeCategory(pickCategoryUpdate(raw, "Communication", now)!).until?.getTime(), Math.floor(inOneHour.getTime() / 1000) * 1000);
});

test("TikTok/Netflix sem categoria no Android entram em Social/Video", () => {
  assert.equal(categoryForReport("com.zhiliaoapp.musically", "Other"), "Social");
  assert.equal(categoryForReport("com.netflix.mediaclient", undefined), "Video");
  assert.equal(categoryForReport("com.Roblox.client", "Other"), "Games");
  // o que o aparelho informou vence a tabela; app desconhecido continua sem categoria
  assert.equal(categoryForReport("com.whatsapp", "Communication"), "Communication");
  assert.equal(categoryForReport("com.miui.calculator", "Other"), null);
});
