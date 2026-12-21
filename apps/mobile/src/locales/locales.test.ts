import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dir = import.meta.dirname;
type Tree = { [k: string]: string | Tree };
const locale = (l: string): Tree => JSON.parse(readFileSync(join(dir, `${l}.json`), "utf8"));
const keys = (t: Tree, prefix = ""): string[] =>
  Object.entries(t).flatMap(([k, v]) => (typeof v === "string" ? [prefix + k] : keys(v, `${prefix}${k}.`)));

test("os 4 idiomas tem exatamente os mesmos textos", () => {
  // Plural forms differ by language (es/fr add "_many"), so compare the base key.
  const base = (l: string) => new Set(keys(locale(l)).map((k) => k.replace(/_(zero|one|two|few|many|other)$/, "")));
  const pt = base("pt");
  for (const l of ["en", "es", "fr"]) {
    const other = base(l);
    assert.deepEqual([...pt].filter((k) => !other.has(k)), [], `faltando em ${l}`);
    assert.deepEqual([...other].filter((k) => !pt.has(k)), [], `sobrando em ${l}`);
  }
});

test("toda acao de auditoria que a pessoa ve tem nome traduzido", () => {
  const src = readFileSync(join(dir, "../../../api/src/services/auditService.ts"), "utf8");
  const enumBody = src.split("AUDIT_ACTION = {")[1]?.split("} as const")[0] ?? "";
  const hidden = src.split("HIDDEN_FROM_USER_LISTS = [")[1]?.split("]")[0] ?? "";
  const actions = [...enumBody.matchAll(/^\s+(\w+): \d+/gm)].map((m) => m[1]).filter((a) => !hidden.includes(`.${a},`));
  assert.ok(actions.length > 25, `extracao encontrou so ${actions.length}`);
  for (const l of ["pt", "en", "es", "fr"]) {
    const names = (locale(l).audit as Tree).action as Tree;
    assert.deepEqual(actions.filter((a) => !names[a]), [], `sem traducao em ${l}`);
  }
});
