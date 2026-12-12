// Config plugin (SO iOS): traducoes das strings de permissao (InfoPlist.strings).
//
// Usa o MESMO mecanismo do campo `locales` do Expo (IOSConfig.Locales: um
// `<lang>.lproj/InfoPlist.strings` por idioma, a partir de um JSON `{ ios: {...} }`),
// mas chamado por aqui em vez de pelo `locales` de topo do app.config. Motivo: o
// `locales` de topo tambem alimenta o `AndroidConfig.Locales.withLocales`, que
// geraria `values-b+<lang>/strings.xml` (vazios) no Android. A regra deste
// trabalho e nao mexer em NADA do Android; este plugin so registra mods de iOS
// (`withXcodeProject`), que o `prebuild --platform android` nem executa.
//
// Os valores padrao (portugues) vao direto no Info.plist pelos plugins de cada
// modulo (ver app.config.ts, que le o mesmo `locales-ios/pt.json`); aqui vao as
// traducoes (en/es/fr) e o proprio pt, para o iOS escolher pelo idioma do
// aparelho. `CFBundleAllowMixedLocalizations` e `CFBundleLocalizations` ficam em
// `ios.infoPlist` no app.config.
//
// Opcoes: { locales: { pt: "./locales-ios/pt.json", ... } } (caminhos a partir
// da raiz do projeto, como no `locales` do Expo).

const { withXcodeProject, IOSConfig } = require("expo/config-plugins");

const withIosPermissionLocales = (config, { locales } = {}) => {
  if (!locales || Object.keys(locales).length === 0) return config;
  return withXcodeProject(config, async (cfg) => {
    cfg.modResults = await IOSConfig.Locales.setLocalesAsync(
      { ...cfg, locales },
      { projectRoot: cfg.modRequest.projectRoot, project: cfg.modResults },
    );
    return cfg;
  });
};

module.exports = withIosPermissionLocales;
