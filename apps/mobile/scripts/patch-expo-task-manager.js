#!/usr/bin/env node
// Aplica (ou confere) o patch local do expo-task-manager. Ver patches/expo-task-manager/README.md
// para o POR QUE (resumo: o TaskService do upstream apaga o registro do TaskManager headless e o
// JS da tarefa de localizacao so roda no primeiro job de cada processo).
//
// Sem dependencia nova (nao usa patch-package): o patch sao DOIS arquivos .java inteiros, guardados
// em apps/mobile/patches/expo-task-manager/. O script so os copia sobre os de node_modules quando
// o arquivo instalado e EXATAMENTE o original conhecido (sha256, com fim de linha normalizado).
// Qualquer outra coisa (atualizaram o expo-task-manager?) NAO e sobrescrita -- falha alto, porque
// um patch cego sobre outra versao e pior do que patch nenhum.
//
//   node apps/mobile/scripts/patch-expo-task-manager.js           aplica; falha se versao desconhecida
//   node apps/mobile/scripts/patch-expo-task-manager.js --check   so confere (exit 1 se nao aplicado)
//   node apps/mobile/scripts/patch-expo-task-manager.js --soft     aplica; AVISA (exit 0) se nao puder
//                                                                  (usado no postinstall: nao quebra npm install)
//
// Idempotente. Chamado por: postinstall da raiz, plugins/withExpoTaskManagerPatch.js (prebuild),
// ship.ps1 e build-aab.ps1.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// Um item por pacote corrigido. O nome do script ficou por historico: hoje ele
// cuida tambem do expo-location (ver patches/expo-location/README.md).
const PACKAGES = [
  {
    pkg: "expo-task-manager",
    version: "56.0.21",
    relDir: path.join("android", "src", "main", "java", "expo", "modules", "taskManager"),
    files: [
      // sha256 do ORIGINAL (LF).
      { name: "TaskService.java", original: "e23b579586e09b6d4ffae805cbd14b78c991d72aaa12d024727ce0659e95930c" },
      { name: "TaskManagerInternalModule.java", original: "25361b5ffa84739918bd0ce31a001b70ed8b12f0c79764e1ee2ec74783e5a91d" },
    ],
    without: "a localizacao de presenca em segundo plano so entrega o 1o job de cada processo",
  },
  {
    pkg: "expo-location",
    version: "56.0.18",
    relDir: path.join("android", "src", "main", "java", "expo", "modules", "location"),
    files: [
      { name: "LocationModule.kt", original: "646cb2b68961d22cfa48897d966398dd0aa09c03864fcb40221fa5def3ad9203" },
      {
        name: path.join("taskConsumers", "LocationTaskConsumer.kt"),
        original: "4ed55ae2a285ffc3add788266ad997808754d82b09559d0d03237ffdc218acb4",
      },
    ],
    without:
      "o GPS do trajeto nao muda de cadencia com o app em segundo plano (gasta bateria) e a retomada " +
      "por push depois de reiniciar o telefone nao sobe o servico de localizacao",
  },
];
const PATCH_ROOT = path.join(__dirname, "..", "patches");

const args = new Set(process.argv.slice(2));
const CHECK = args.has("--check");
const SOFT = args.has("--soft");

function normalized(buf) {
  return Buffer.from(buf.toString("utf8").replace(/\r\n/g, "\n"), "utf8");
}
function sha(buf) {
  return crypto.createHash("sha256").update(normalized(buf)).digest("hex");
}

function findPackageDir(pkg) {
  // Hoisted na raiz do monorepo ou local do workspace: deixa o Node resolver.
  const start = [__dirname, path.join(__dirname, "..")];
  for (const from of start) {
    try {
      return path.dirname(require.resolve(`${pkg}/package.json`, { paths: [from] }));
    } catch {
      /* tenta o proximo */
    }
  }
  return null;
}

/** O app pede para compilar o pacote do fonte (e nao do AAR)? */
function buildsFromSource(pkgName) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
    const al = (pkg.expo && pkg.expo.autolinking) || {};
    const list = [...((al.android && al.android.buildFromSource) || []), ...(al.buildFromSource || [])];
    return list.some((p) => {
      try {
        return new RegExp(`^(?:${p})$`).test(pkgName);
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

/** Pura (exportada para teste): o que fazer com o arquivo instalado. */
function decide(installedSha, patchedSha, originalSha) {
  if (installedSha === patchedSha) return "already";
  if (installedSha === originalSha) return "apply";
  return "unknown";
}

function patchPackage(spec, problems) {
  const pkgDir = findPackageDir(spec.pkg);
  if (!pkgDir) {
    // Ex.: instalacao so da API. Nao ha o que corrigir.
    console.log(`[patch] ${spec.pkg} nao instalado -- nada a fazer.`);
    return 0;
  }
  const version = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")).version;
  let applied = 0;

  // O SDK 56 traz o modulo PRE-COMPILADO (local-maven-repo/.../*.aar) e o
  // Gradle usa esse AAR: corrigir o fonte sem isto e um patch "aplicado" que
  // nunca entra no APK (aconteceu em 2026-12-20 -- nenhuma linha "taskmgr:" no
  // logcat). apps/mobile/package.json expo.autolinking.android.buildFromSource
  // precisa listar o pacote.
  if (!buildsFromSource(spec.pkg)) {
    problems.push(
      `apps/mobile/package.json: falta "${spec.pkg}" em "expo.autolinking.android.buildFromSource" ` +
        "-- sem isso o Gradle usa o AAR pre-compilado e o patch nao entra no APK",
    );
  }

  for (const f of spec.files) {
    const src = path.join(PATCH_ROOT, spec.pkg, f.name);
    const dst = path.join(pkgDir, spec.relDir, f.name);
    if (!fs.existsSync(src)) {
      problems.push(`${f.name}: arquivo do patch ausente em ${src}`);
      continue;
    }
    if (!fs.existsSync(dst)) {
      problems.push(`${f.name}: nao existe em ${dst} (estrutura do pacote mudou?)`);
      continue;
    }
    const patched = fs.readFileSync(src);
    const decision = decide(sha(fs.readFileSync(dst)), sha(patched), f.original);
    if (decision === "already") continue;
    if (decision === "unknown") {
      problems.push(
        `${f.name}: conteudo instalado nao e o original do ${spec.pkg}@${spec.version} ` +
          `(versao instalada: ${version}). Reabra o patch contra a versao nova antes de aplicar.`,
      );
      continue;
    }
    if (CHECK) {
      problems.push(`${f.name}: patch NAO aplicado (rode node apps/mobile/scripts/patch-expo-task-manager.js)`);
      continue;
    }
    fs.writeFileSync(dst, normalized(patched));
    applied++;
    console.log(`[patch] aplicado: ${spec.pkg}/${f.name}`);
  }
  return applied;
}

function main() {
  let code = 0;
  for (const spec of PACKAGES) {
    const problems = [];
    const applied = patchPackage(spec, problems);
    if (problems.length === 0) {
      if (applied === 0) console.log(`[patch] ok (${spec.pkg} ja corrigido).`);
      continue;
    }
    const msg = `[patch] ${spec.pkg} ${CHECK ? "FALHA" : SOFT ? "AVISO" : "ERRO"}:\n  - ${problems.join("\n  - ")}`;
    if (SOFT) {
      console.warn(msg);
      console.warn(`[patch] SEM o patch do ${spec.pkg}, ${spec.without}.`);
      continue;
    }
    console.error(msg);
    code = 1;
  }
  return code;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { decide, sha, normalized, PACKAGES };
