import { test } from "node:test";
import assert from "node:assert/strict";
import { siteUrl } from "./siteLinks.ts";

test("links do site por idioma", () => {
  assert.equal(siteUrl("home", "pt"), "https://wardyou.com/");
  assert.equal(siteUrl("home", "ja"), "https://wardyou.com/en/");
  assert.equal(siteUrl("contact", "pt"), "https://wardyou.com/contato/");
  assert.equal(siteUrl("kids", "pt-BR"), "https://wardyou.com/criancas/");
  assert.equal(siteUrl("kids", "en"), "https://wardyou.com/en/kids/");
  assert.equal(siteUrl("kids", "es"), "https://wardyou.com/es/ninos/");
  assert.equal(siteUrl("contact", "fr"), "https://wardyou.com/fr/contact/");
});

test("idioma desconhecido cai para ingles", () => {
  assert.equal(siteUrl("contact", "de"), "https://wardyou.com/en/contact/");
});
