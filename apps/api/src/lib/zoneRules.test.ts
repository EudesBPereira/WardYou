import { test } from "node:test";
import assert from "node:assert/strict";
import { exitMargin, nextInside, zoneAlertSpec } from "./zoneRules.js";
import { renderPush } from "./pushMessages.js";

test("entrar exige estar dentro do raio", () => {
  assert.equal(nextInside(false, 199, 200), true);
  assert.equal(nextInside(false, 201, 200), false);
  assert.equal(nextInside(null, 150, 200), true);
});

test("sair exige passar do raio + folga (sem oscilar na borda)", () => {
  // raio 200 -> folga max(50, 40) = 50
  assert.equal(exitMargin(200), 50);
  assert.equal(nextInside(true, 230, 200), true); // jitter na borda: continua dentro
  assert.equal(nextInside(true, 251, 200), false);
  // raio grande: folga proporcional
  assert.equal(exitMargin(1000), 200);
  assert.equal(nextInside(true, 1150, 1000), true);
});

test("texto do aviso", () => {
  const text = (entered: boolean) => {
    const a = zoneAlertSpec("Ana", "Escola", entered);
    return renderPush(a.key, a.params, "pt");
  };
  assert.equal(text(true).title, "📍 Ana chegou em Escola");
  assert.equal(text(false).title, "📍 Ana saiu de Escola");
  assert.equal(text(true).body, "Toque para ver no mapa.");
});
