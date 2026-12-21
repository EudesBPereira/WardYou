const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { decide, sha, normalized } = require("./patch-expo-task-manager.js");

test("decide: ja aplicado / aplicar / versao desconhecida", () => {
  assert.equal(decide("p", "p", "o"), "already");
  assert.equal(decide("o", "p", "o"), "apply");
  assert.equal(decide("x", "p", "o"), "unknown");
});

test("sha ignora fim de linha (checkout CRLF no Windows nao muda o hash)", () => {
  assert.equal(sha(Buffer.from("a\r\nb\r\n")), sha(Buffer.from("a\nb\n")));
  assert.equal(normalized(Buffer.from("a\r\nb")).toString(), "a\nb");
});

test("os arquivos do patch existem e carregam a marca WARDYOU PATCH", () => {
  const dir = path.join(__dirname, "..", "patches", "expo-task-manager");
  for (const f of ["TaskService.java", "TaskManagerInternalModule.java"]) {
    const txt = fs.readFileSync(path.join(dir, f), "utf8");
    assert.match(txt, /WARDYOU PATCH/, f);
  }
  const svc = fs.readFileSync(path.join(dir, "TaskService.java"), "utf8");
  // O defeito: o upstream apagava o registro headless ao invalidar. Nao pode voltar.
  assert.doesNotMatch(svc, /if \(getAppLoader\(\)\.invalidateApp\(appScopeKey\)\) \{\s*sHeadlessTaskManagers\.remove/);
});
