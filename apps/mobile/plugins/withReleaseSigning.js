// Config plugin: assinatura de release, versionCode e pin do CMake no
// android/app/build.gradle.
//
// POR QUE UM PLUGIN: `apps/mobile/android/` e GERADO por `expo prebuild` e esta
// no .gitignore. Editar o build.gradle a mao se perde no proximo prebuild (foi
// assim que o pin do CMake virou "edicao manual que precisa ser reaplicada").
// Tudo que precisa sobreviver ao prebuild tem que entrar por aqui.
//
// O QUE FAZ
//  1. signingConfigs.release: le `apps/mobile/android-signing/keystore.properties`
//     (gitignored) OU as variaveis de ambiente WARDYOU_KEYSTORE_FILE /
//     WARDYOU_KEYSTORE_PASSWORD / WARDYOU_KEY_ALIAS / WARDYOU_KEY_PASSWORD.
//  2. `bundleRelease` (o AAB da Play) FALHA se nao houver a chave real. Nunca
//     sobe AAB assinado com o debug keystore.
//  3. `assembleRelease` (APK de teste) continua assinando com o debug keystore
//     MESMO quando a upload key existe -- de proposito: trocar a assinatura faz o
//     Android recusar a atualizacao por cima do app ja instalado nos aparelhos de
//     QA (INSTALL_FAILED_UPDATE_INCOMPATIBLE), e desinstalar apaga as permissoes
//     (acessibilidade so o fundador religa). Para assinar o APK com a upload key
//     de proposito: WARDYOU_SIGN_APK_WITH_RELEASE_KEY=1.
//     Sem a chave, o APK cai no debug com um aviso alto no log.
//  4. versionCode: `-PwardyouVersionCode=N` sobrepoe o valor gravado no prebuild
//     (build-aab.ps1 usa isso para ter um codigo novo a cada upload sem prebuild).
//  5. Pin do CMake 3.30.5 (Windows MAX_PATH com a New Architecture).
//
// Idempotente: roda por cima de um build.gradle ja processado.

const { withAppBuildGradle } = require("expo/config-plugins");

const CMAKE_VERSION = "3.30.5";
const M = {
  helpersStart: "// >>> wardyou-release-signing:helpers",
  helpersEnd: "// <<< wardyou-release-signing:helpers",
  configStart: "// >>> wardyou-release-signing:config",
  configEnd: "// <<< wardyou-release-signing:config",
};

const HELPERS = `${M.helpersStart}
// Gerado por plugins/withReleaseSigning.js -- NAO edite aqui (some no proximo prebuild).
def wardyouSigningFile = rootProject.file('../android-signing/keystore.properties')
def wardyouSigningProps = new Properties()
if (wardyouSigningFile.exists()) {
    wardyouSigningFile.withInputStream { wardyouSigningProps.load(it) }
}
def wardyouSigningValue = { String propKey, String envKey ->
    def v = System.getenv(envKey) ?: wardyouSigningProps.getProperty(propKey)
    return (v != null && !v.trim().isEmpty()) ? v.trim() : null
}
def wardyouStoreFileRaw = wardyouSigningValue('storeFile', 'WARDYOU_KEYSTORE_FILE')
def wardyouStorePassword = wardyouSigningValue('storePassword', 'WARDYOU_KEYSTORE_PASSWORD')
def wardyouKeyAlias = wardyouSigningValue('keyAlias', 'WARDYOU_KEY_ALIAS')
def wardyouKeyPassword = wardyouSigningValue('keyPassword', 'WARDYOU_KEY_PASSWORD') ?: wardyouStorePassword
def wardyouStoreFile = null
if (wardyouStoreFileRaw != null) {
    def f = new File(wardyouStoreFileRaw)
    wardyouStoreFile = f.isAbsolute() ? f : new File(wardyouSigningFile.parentFile, wardyouStoreFileRaw)
    // Chave declarada mas arquivo ausente e erro de configuracao: nao cair em silencio no debug.
    if (!wardyouStoreFile.exists()) {
        throw new GradleException("WardYou: storeFile declarado (\${wardyouStoreFile}) nao existe.")
    }
}
def wardyouHasReleaseKey = (wardyouStoreFile != null && wardyouStorePassword != null && wardyouKeyAlias != null)
def wardyouTasks = gradle.startParameter.taskNames.collect { it.toLowerCase() }
def wardyouBuildsBundle = wardyouTasks.any { it.contains('bundle') }
def wardyouBuildsReleaseApk = wardyouTasks.any { it.contains('assemblerelease') || it.contains('installrelease') }
def wardyouRequireKey = System.getenv('WARDYOU_REQUIRE_RELEASE_KEY') == '1'
def wardyouApkWithReleaseKey = System.getenv('WARDYOU_SIGN_APK_WITH_RELEASE_KEY') == '1'
// Chave real: sempre no AAB; no APK so se pedido (ver cabecalho do plugin).
def wardyouUseReleaseKey = wardyouHasReleaseKey && (wardyouBuildsBundle || wardyouApkWithReleaseKey)
if ((wardyouBuildsBundle || wardyouRequireKey) && !wardyouHasReleaseKey) {
    throw new GradleException(
        "WardYou: build de LOJA sem upload key. Crie apps/mobile/android-signing/keystore.properties " +
        "(powershell -File apps/mobile/scripts/create-upload-key.ps1) ou defina WARDYOU_KEYSTORE_FILE/" +
        "WARDYOU_KEYSTORE_PASSWORD/WARDYOU_KEY_ALIAS. Um AAB assinado com o debug keystore e recusado pela Play.")
}
if (wardyouBuildsReleaseApk && !wardyouUseReleaseKey) {
    logger.warn("\\n" +
        "**********************************************************************\\n" +
        "* WARNING: APK de release assinado com o DEBUG KEYSTORE (so para teste).\\n" +
        "* NAO distribua para a Play nem para usuarios. A Play so aceita AAB\\n" +
        "* assinado com a upload key (build-aab.ps1).\\n" +
        "**********************************************************************\\n")
}
${M.helpersEnd}
`;

const SIGNING_BLOCK = `${M.configStart}
        release {
            if (wardyouUseReleaseKey) {
                storeFile wardyouStoreFile
                storePassword wardyouStorePassword
                keyAlias wardyouKeyAlias
                keyPassword wardyouKeyPassword
            } else {
                // Debug keystore: so builds de teste locais (ver helpers acima).
                storeFile file('debug.keystore')
                storePassword 'android'
                keyAlias 'androiddebugkey'
                keyPassword 'android'
            }
        }
        ${M.configEnd}
`;

function stripBlock(src, start, end, eatBlankLine) {
  const s = src.indexOf(start);
  if (s === -1) return src;
  const e = src.indexOf(end, s);
  if (e === -1) throw new Error(`withReleaseSigning: marcador ${start} sem fechamento em build.gradle`);
  // remove tambem a quebra de linha final e a indentacao que antecede o marcador
  let from = s;
  while (from > 0 && (src[from - 1] === " " || src[from - 1] === "\t")) from--;
  let to = e + end.length;
  if (src[to] === "\r") to++;
  if (src[to] === "\n") to++;
  if (eatBlankLine && src[to] === "\n") to++;
  return src.slice(0, from) + src.slice(to);
}

/** Funcao pura (testavel): recebe o texto do build.gradle, devolve o patch. */
function patchAppBuildGradle(src, { versionCode } = {}) {
  let out = src;
  const crlf = out.includes("\r\n");
  if (crlf) out = out.replace(/\r\n/g, "\n");

  out = stripBlock(out, M.helpersStart, M.helpersEnd, true);
  out = stripBlock(out, M.configStart, M.configEnd);

  // 1) helpers antes do bloco `android {` (escopo de script, visivel nos closures).
  const androidIdx = out.search(/^android\s*\{/m);
  if (androidIdx === -1) throw new Error("withReleaseSigning: bloco `android {` nao encontrado no build.gradle");
  out = out.slice(0, androidIdx) + HELPERS + "\n" + out.slice(androidIdx);

  // 2) buildTypes.release usa signingConfigs.release (ANTES de inserir o bloco
  //    signingConfigs.release, para o regex nao confundir os dois `release {`).
  const buildTypesIdx = out.search(/buildTypes\s*\{/);
  if (buildTypesIdx === -1) throw new Error("withReleaseSigning: bloco `buildTypes {` nao encontrado");
  const head = out.slice(0, buildTypesIdx);
  let tail = out.slice(buildTypesIdx);
  const before = tail;
  tail = tail.replace(/(release\s*\{[^}]*?)signingConfig\s+signingConfigs\.debug/, "$1signingConfig signingConfigs.release");
  if (tail === before && !/release\s*\{[^}]*?signingConfig\s+signingConfigs\.release/.test(tail)) {
    throw new Error("withReleaseSigning: nao achei `signingConfig signingConfigs.debug` em buildTypes.release");
  }
  out = head + tail;

  // 3) signingConfigs.release, ao lado do debug.
  const sc = out.match(/signingConfigs\s*\{\n((?:.|\n)*?)\n(\s*)\}\n\s*buildTypes/);
  if (!sc) throw new Error("withReleaseSigning: bloco `signingConfigs { ... }` nao encontrado");
  const insertAt = out.indexOf(sc[0]) + sc[0].indexOf("\n" + sc[2] + "}\n") + 1;
  out = out.slice(0, insertAt) + "        " + SIGNING_BLOCK + out.slice(insertAt);

  // 4) versionCode: valor gravado + override por -PwardyouVersionCode.
  if (versionCode != null) {
    // ATRIBUICAO, nao chamada: em Groovy `versionCode (x).toString()` e lido
    // como `versionCode(x)` seguido de `.toString()` no RETORNO da chamada
    // (null) -> "For input string: null". O regex aceita as tres formas para o
    // prebuild sem --clean continuar idempotente.
    const re = /versionCode\s*(?:=\s*)?(?:\d+|\(findProperty\('wardyouVersionCode'\) \?: \d+\)\.toString\(\)\.toInteger\(\))/;
    if (!re.test(out)) throw new Error("withReleaseSigning: `versionCode` nao encontrado em defaultConfig");
    out = out.replace(re, `versionCode = (findProperty('wardyouVersionCode') ?: ${Number(versionCode)}).toString().toInteger()`);
  }

  // 5) pin do CMake (so se ainda nao houver um).
  if (!/cmake\s*\{\s*version\s/.test(out)) {
    const ns = out.search(/^\s*namespace\s/m);
    if (ns === -1) throw new Error("withReleaseSigning: `namespace` nao encontrado (para o pin do CMake)");
    out = out.slice(0, ns) +
      `    externalNativeBuild { cmake { version "${CMAKE_VERSION}" } }\n\n` + out.slice(ns);
  }

  return crlf ? out.replace(/\n/g, "\r\n") : out;
}

const withReleaseSigning = (config) =>
  withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = patchAppBuildGradle(cfg.modResults.contents, {
      versionCode: cfg.android?.versionCode,
    });
    return cfg;
  });

module.exports = withReleaseSigning;
module.exports.patchAppBuildGradle = patchAppBuildGradle;
