// Config plugin: R8 (minify + shrinkResources) nos builds de release do Android.
//
// POR QUE: a Play exige otimizacao de DEX (>= 25% de cobertura para apps com
// mais de 10 MB de DEX; prazo 2027-02-15) e o APK tinha ~53 MB de DEX sem R8.
// Ver docs/store/google-play-readiness.md, R4.
//
// COMO (sobrevive ao prebuild, `android/` e gerado):
//  1. gradle.properties: android.enableMinifyInReleaseBuilds=true e
//     android.enableShrinkResourcesInReleaseBuilds=true -- o build.gradle do
//     template do Expo ja le essas duas propriedades em buildTypes.release.
//  2. android/app/proguard-rules.pro (ja ligado ao release pelo template) recebe,
//     entre marcadores, o conteudo de plugins/android/wardyou-proguard-rules.pro.
//     Idempotente: reescreve o bloco a cada prebuild, mesmo sem --clean.
//
// DESLIGAR para diagnosticar (so no build, sem prebuild):
//   ./gradlew :app:assembleRelease -Pandroid.enableMinifyInReleaseBuilds=false
//                                  -Pandroid.enableShrinkResourcesInReleaseBuilds=false
// (-P tem precedencia sobre gradle.properties.)

const fs = require("fs");
const path = require("path");
const { withGradleProperties, withDangerousMod } = require("expo/config-plugins");

const START = "# >>> wardyou-shrink-rules (gerado por plugins/withAndroidShrink.js)";
const END = "# <<< wardyou-shrink-rules";
const RULES_FILE = path.join(__dirname, "android", "wardyou-proguard-rules.pro");

const PROPS = {
  "android.enableMinifyInReleaseBuilds": "true",
  "android.enableShrinkResourcesInReleaseBuilds": "true",
};

/** Pura (testavel): devolve o proguard-rules.pro com o bloco WardYou (re)escrito. */
function injectRules(existing, rules) {
  const crlf = existing.includes("\r\n");
  let out = existing.replace(/\r\n/g, "\n");
  const s = out.indexOf(START);
  if (s !== -1) {
    const e = out.indexOf(END, s);
    if (e === -1) throw new Error("withAndroidShrink: marcador de abertura sem fechamento em proguard-rules.pro");
    out = (out.slice(0, s) + out.slice(e + END.length)).replace(/\n{3,}/g, "\n\n");
  }
  out = out.replace(/\s+$/, "");
  out += `${out ? "\n\n" : ""}${START}\n${rules.replace(/\r\n/g, "\n").replace(/\s+$/, "")}\n${END}\n`;
  return crlf ? out.replace(/\n/g, "\r\n") : out;
}

const withAndroidShrink = (config) => {
  config = withGradleProperties(config, (cfg) => {
    for (const [key, value] of Object.entries(PROPS)) {
      const hit = cfg.modResults.find((p) => p.type === "property" && p.key === key);
      if (hit) hit.value = value;
      else cfg.modResults.push({ type: "property", key, value });
    }
    return cfg;
  });
  config = withDangerousMod(config, [
    "android",
    async (cfg) => {
      const file = path.join(cfg.modRequest.platformProjectRoot, "app", "proguard-rules.pro");
      const rules = fs.readFileSync(RULES_FILE, "utf8");
      const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, injectRules(existing, rules));
      return cfg;
    },
  ]);
  return config;
};

module.exports = withAndroidShrink;
module.exports.injectRules = injectRules;
