import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNewAppAlert, type NewAppAlert } from "./newAppAlert.js";
import { renderPush } from "./pushMessages.js";

const pt = (a: NewAppAlert | null) => renderPush(a!.key, a!.params, "pt");

test("um app: nome no corpo", () => {
  const a = pt(buildNewAppAlert("Ana", ["TikTok"]));
  assert.equal(a.title, "📲 Ana instalou um app");
  assert.match(a.body, /^TikTok\. /);
});

test("varios: ate 3 nomes e 'e mais N'", () => {
  const a = pt(buildNewAppAlert("Ana", ["A", "B", "C", "D", "E"]));
  assert.equal(a.title, "📲 Ana instalou 5 apps");
  assert.match(a.body, /^A, B, C e mais 2\. /);
});

test("exatamente 3: sem 'e mais'", () => {
  assert.match(pt(buildNewAppAlert("Ana", ["A", "B", "C"])).body, /^A, B, C\. /);
});

test("rotulos vazios/repetidos nao contam; nada = sem aviso", () => {
  assert.equal(buildNewAppAlert("Ana", ["", "  "]), null);
  assert.equal(pt(buildNewAppAlert("Ana", ["X", "X"])).title, "📲 Ana instalou um app");
});

test("o mesmo aviso sai nos outros idiomas", () => {
  const a = buildNewAppAlert("Ana", ["A", "B", "C", "D", "E"])!;
  assert.equal(renderPush(a.key, a.params, "en").body, "A, B, C and 2 more. Tap to review and decide whether to allow them.");
  assert.equal(renderPush(a.key, a.params, "es").title, "📲 Ana instaló 5 apps");
});
