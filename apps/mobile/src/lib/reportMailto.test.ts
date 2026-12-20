import test from "node:test";
import assert from "node:assert/strict";
import { buildDiagnosticsLines, buildMailto } from "./reportMailto.ts";

const labels = { appVersion: "App", os: "OS", device: "Device", language: "Lang", role: "Role" };

test("diagnostico inclui apenas os campos nao sensiveis", () => {
  const lines = buildDiagnosticsLines(
    { appVersion: "1.0.0 (42)", os: "Android 14", device: "Pixel 8", language: "pt", role: "guardian" },
    labels,
  );
  assert.deepEqual(lines, ["App: 1.0.0 (42)", "OS: Android 14", "Device: Pixel 8", "Lang: pt", "Role: guardian"]);
});

test("modelo ausente nao gera linha vazia", () => {
  const lines = buildDiagnosticsLines(
    { appVersion: "1.0.0", os: "Android 12", device: null, language: "en", role: "member" },
    labels,
  );
  assert.equal(lines.length, 4);
  assert.ok(!lines.some((l) => l.startsWith("Device")));
});

test("mailto codifica assunto e corpo com quebras de linha", () => {
  const url = buildMailto("a@b.com", "Oi & tchau", "linha1\nlinha2");
  assert.equal(url, "mailto:a@b.com?subject=Oi%20%26%20tchau&body=linha1%0Alinha2");
});
