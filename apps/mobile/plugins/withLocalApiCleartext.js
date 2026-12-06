// Config plugin: build de TESTE apontando para a API local (http://localhost:3000)
// via `adb reverse tcp:3000 tcp:3000`.
//
// O Android 9+ bloqueia HTTP em claro no build de release. Com
// WARDYOU_LOCAL_API=1 no ambiente do prebuild, este plugin libera cleartext SO
// para localhost/127.0.0.1 (network_security_config com domain-config); o resto
// continua exigindo HTTPS.
//
// Sem a variavel, o plugin REMOVE o atributo e o XML. Isso importa porque o
// prebuild sem --clean reaproveita o android/ existente: um build de loja
// gerado logo depois de um build local herdaria a liberacao.
//
// Uso: ver apps/mobile/scripts/build-local-api.ps1.

const fs = require("fs");
const path = require("path");
const { withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

const XML_NAME = "wardyou_local_api_network";
const XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- Gerado por plugins/withLocalApiCleartext.js (WARDYOU_LOCAL_API=1). Build de TESTE. -->
<network-security-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">localhost</domain>
        <domain includeSubdomains="false">127.0.0.1</domain>
    </domain-config>
</network-security-config>
`;

const enabled = () => process.env.WARDYOU_LOCAL_API === "1";

const withLocalApiCleartext = (config) => {
  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (app) {
      if (enabled()) app.$["android:networkSecurityConfig"] = `@xml/${XML_NAME}`;
      else if (app.$["android:networkSecurityConfig"] === `@xml/${XML_NAME}`) {
        delete app.$["android:networkSecurityConfig"];
      }
    }
    return cfg;
  });
  config = withDangerousMod(config, [
    "android",
    async (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, "app", "src", "main", "res", "xml");
      const file = path.join(dir, `${XML_NAME}.xml`);
      if (enabled()) {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, XML);
      } else if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
      return cfg;
    },
  ]);
  return config;
};

module.exports = withLocalApiCleartext;
