import { test } from "node:test";
import assert from "node:assert/strict";
import { deepLinkPath } from "./deepLinkPath.ts";

test("links do WardYou viram rota, com os parametros", () => {
  assert.equal(deepLinkPath("wardyou://antifurto-triggered?at=1&n=abc"), "/antifurto-triggered?at=1&n=abc");
  assert.equal(deepLinkPath("wardyou:///sos"), "/sos");
  assert.equal(deepLinkPath("wardyou://travel/invite/K7Q"), "/travel/invite/K7Q");
  assert.equal(deepLinkPath("https://app.wardyou.com/join/ABC"), "/join/ABC");
});

test("abrir pelo icone ou link de outro dono nao navega", () => {
  for (const u of [null, undefined, "", "wardyou://", "https://exemplo.com/sos", "https://app.wardyou.com.br/sos"]) {
    assert.equal(deepLinkPath(u), null);
  }
});
