// Config plugin (SO iOS): trava no Info.plist o que a App Store revisa e que
// plugins de terceiros costumam alargar por conta propria.
//
// 1. UIBackgroundModes = allowlist exata (opcao `backgroundModes`).
//    Apple 2.5.4: cada modo precisa de uso real. O `expo-task-manager` (auto-
//    aplicado por ser dependencia) EMPURRA "fetch" no Info.plist sem opcao para
//    desligar -- medido com `expo config --type introspect`. Sem o filtro, o
//    `["location"]` do app.config nao bastaria. Se um dia entrar um modo novo
//    (ex.: "remote-notification" com o emissor APNs), ele tem que entrar na
//    allowlist em app.config.ts: e de proposito que nao entre sozinho.
//
// 2. NSAppTransportSecurity.NSAllowsArbitraryLoads = false.
//    O base mod do Expo parte de `true` (conveniencia de dev). A API do WardYou e
//    HTTPS; "arbitrary loads" na App Store exige justificativa e e flag de
//    revisao. A excecao de `localhost` do proprio Expo permanece (dev local).
//
// A ordem importa: mods rodam em ordem INVERSA a da declaracao, e os plugins
// auto-aplicados (como o expo-task-manager) sao declarados DEPOIS dos do
// usuario -- logo o mod deste plugin roda por ultimo e ve o resultado final.
// So registra `withInfoPlist` (iOS): o prebuild Android nao executa nada daqui.

const { withInfoPlist } = require("expo/config-plugins");

const withIosStoreInfoPlist = (config, { backgroundModes } = {}) =>
  withInfoPlist(config, (cfg) => {
    const plist = cfg.modResults;

    if (Array.isArray(backgroundModes)) {
      const current = Array.isArray(plist.UIBackgroundModes) ? plist.UIBackgroundModes : [];
      // Allowlist, na ordem declarada: quem so esta no plist (de plugin) cai fora;
      // quem esta na allowlist entra mesmo que nenhum plugin o tenha posto.
      const kept = backgroundModes.filter(Boolean);
      const dropped = current.filter((m) => !kept.includes(m));
      if (dropped.length > 0) {
        console.log(`[withIosStoreInfoPlist] UIBackgroundModes: removendo ${dropped.join(", ")} (fora da allowlist).`);
      }
      plist.UIBackgroundModes = kept;
    }

    plist.NSAppTransportSecurity = {
      ...(plist.NSAppTransportSecurity ?? {}),
      NSAllowsArbitraryLoads: false,
    };
    return cfg;
  });

module.exports = withIosStoreInfoPlist;
