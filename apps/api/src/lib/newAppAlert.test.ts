import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNewAppAlert } from "./newAppAlert.js";

test("um app: nome no corpo", () => {
  const a = buildNewAppAlert("Ana", ["TikTok"]);
  assert.equal(a?.title, "📲 Ana instalou um app");
  assert.match(a!.body, /^TikTok\. /);
});

test("varios: ate 3 nomes e 'e mais N'", () => {
  const a = buildNewAppAlert("Ana", ["A", "B", "C", "D", "E"]);
  assert.equal(a?.title, "📲 Ana instalou 5 apps");
  assert.match(a!.body, /^A, B, C e mais 2\. /);
});

test("exatamente 3: sem 'e mais'", () => {
  assert.match(buildNewAppAlert("Ana", ["A", "B", "C"])!.body, /^A, B, C\. /);
});

test("rotulos vazios/repetidos nao contam; nada = sem aviso", () => {
  assert.equal(buildNewAppAlert("Ana", ["", "  "]), null);
  assert.equal(buildNewAppAlert("Ana", ["X", "X"])?.title, "📲 Ana instalou um app");
});
