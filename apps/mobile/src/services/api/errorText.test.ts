import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { apiErrorText } from "./errorText.ts";

const LANGS = ["pt", "en", "es", "fr"] as const;
const load = (l: string) =>
  JSON.parse(readFileSync(new URL(`../../locales/${l}.json`, import.meta.url), "utf8")) as { errors: Record<string, string> };
const tFor = (l: string) => {
  const { errors } = load(l);
  return ((key: string, o?: { defaultValue?: string }) => errors[key.replace("errors.", "")] ?? o?.defaultValue ?? key) as never;
};

test("codigo conhecido sai no idioma do app, nunca a mensagem do servidor", () => {
  const e = { status: 401, code: "InvalidCredentials", message: "E-mail ou senha invalidos." };
  assert.equal(apiErrorText(e, tFor("en")), load("en").errors.InvalidCredentials);
  assert.notEqual(apiErrorText(e, tFor("en")), e.message);
});

test("codigo desconhecido, sem codigo ou valor estranho cai no generico", () => {
  for (const e of [{ status: 400, code: "Nope", message: "x" }, { status: 500, message: "x" }, new Error("x"), null, "x", { code: "a.b" }]) {
    assert.equal(apiErrorText(e, tFor("fr")), load("fr").errors.generic);
  }
});

test("rede e excesso de tentativas tem texto proprio", () => {
  assert.equal(apiErrorText({ name: "NetworkError" }, tFor("es")), load("es").errors.network);
  assert.equal(apiErrorText({ status: 429 }, tFor("es")), load("es").errors.TooManyRequests);
});

test("os 4 idiomas tem os mesmos codigos", () => {
  const keys = Object.keys(load("pt").errors).sort();
  for (const l of LANGS) assert.deepEqual(Object.keys(load(l).errors).sort(), keys, l);
});
