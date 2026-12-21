// Config plugin: garante o patch local do expo-task-manager no prebuild.
//
// POR QUE: o TaskService do upstream apaga o registro do TaskManager headless depois de cada
// lote de eventos, e o JS da tarefa de localizacao (presenca/viagem) so roda no primeiro job de
// cada processo. Diagnostico e correcao em patches/expo-task-manager/README.md.
//
// O patch normalmente ja foi aplicado pelo `postinstall` da raiz; isto cobre o caso de
// node_modules ter sido restaurado/copiado sem rodar scripts, e FALHA o prebuild se a versao
// instalada nao for a que o patch conhece (melhor parar aqui do que gerar um APK sem o conserto).
const path = require("path");
const { spawnSync } = require("child_process");
const { withDangerousMod } = require("expo/config-plugins");

const SCRIPT = path.join(__dirname, "..", "scripts", "patch-expo-task-manager.js");

const withExpoTaskManagerPatch = (config) =>
  withDangerousMod(config, [
    "android",
    async (cfg) => {
      const r = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8" });
      if (r.stdout) process.stdout.write(r.stdout);
      if (r.status !== 0) {
        throw new Error(`withExpoTaskManagerPatch: ${r.stderr || "falha ao aplicar o patch do expo-task-manager"}`);
      }
      return cfg;
    },
  ]);

module.exports = withExpoTaskManagerPatch;
