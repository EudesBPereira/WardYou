import test from "node:test";
import assert from "node:assert/strict";
import { pickLanguage } from "./requestLanguage.js";
import { PUSH_LANGS } from "./pushMessages.js";
import { resetPage, resetPasswordEmail, resetResultPage } from "./resetTemplates.js";
import { joinPage } from "../routes/join.js";

test("idioma: escolha explicita > Accept-Language por peso > ingles", () => {
  assert.equal(pickLanguage("fr", "pt-BR"), "fr");
  assert.equal(pickLanguage("xx", "pt-BR,pt;q=0.9"), "pt");
  assert.equal(pickLanguage(undefined, "en;q=0.3, es-MX;q=0.8"), "es");
  assert.equal(pickLanguage(undefined, "ja, fr;q=0.5"), "fr");
  assert.equal(pickLanguage(undefined, "pt;q=0, de"), "en");
  assert.equal(pickLanguage(["fr"], undefined), "en");
  assert.equal(pickLanguage(undefined, undefined), "en");
});

test("paginas e e-mail do servidor existem nos 4 idiomas, sem portugues nos outros", () => {
  for (const l of PUSH_LANGS) {
    const mail = resetPasswordEmail("Ana Lima", "https://x/r?token=t", l);
    const pages = [mail.html, resetPage("tok", l), resetResultPage("invalid", l), joinPage("ABCD1234", l)];
    for (const html of pages) {
      assert.match(html, new RegExp(`<html lang="${l}"`));
      assert.doesNotMatch(html, /undefined|\[object/);
      if (l !== "pt") assert.doesNotMatch(html, /senha|você|família/i);
    }
    assert.ok(mail.text.includes("https://x/r?token=t") && mail.text.includes("Ana"));
    assert.ok(joinPage("ABCD1234", l).includes("wardyou://join/ABCD1234"));
  }
});

test("o texto embutido no script nao quebra com apostrofo nem fecha a tag", () => {
  const html = resetPage("a</script><b>", "fr");
  assert.equal(html.match(/<\/script>/g)?.length, 1);
});
