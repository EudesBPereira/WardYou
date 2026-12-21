import type { ExpoConfig, ConfigContext } from "expo/config";
// Strings de permissao do iOS em portugues (idioma padrao). Fonte unica: o MESMO
// arquivo vira o valor do Info.plist (abaixo, via plugins de cada modulo) e o
// pt.lproj/InfoPlist.strings (plugins/withIosPermissionLocales). en/es/fr ficam
// ao lado, em locales-ios/.
import iosPt from "./locales-ios/pt.json";

// Modos de fundo do iOS: allowlist EXATA, aplicada no Info.plist final pelo plugin
// withIosStoreInfoPlist (o expo-task-manager empurra "fetch" por conta propria).
const IOS_BACKGROUND_MODES = ["location"];

// Secrets come from the environment (.env / EAS secrets), never hardcoded.
// - GOOGLE_MAPS_ANDROID_KEY / GOOGLE_MAPS_IOS_KEY: native Maps SDK keys
// - EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY: Maps JS API key for the web preview (restrict by HTTP referrer)
const androidMapsKey = process.env.GOOGLE_MAPS_ANDROID_KEY ?? "";
const iosMapsKey = process.env.GOOGLE_MAPS_IOS_KEY ?? "";

// Versao publica (versionName) e codigo de versao da Play (android.versionCode).
// versionCode precisa ser um inteiro que SO CRESCE a cada upload (a Play recusa
// repetido ou menor; teto 2.100.000.000). Regra: minutos UTC desde 2026-01-01
// (~480 mil em dez/2026; so estoura em milenios), a menos que WARDYOU_VERSION_CODE
// force um valor. scripts/build-aab.ps1 calcula o mesmo numero e o passa ao Gradle
// (-PwardyouVersionCode), entao NAO precisa de prebuild a cada upload.
// Ver docs/launch/impl/D.md.
const VERSION_NAME = process.env.WARDYOU_VERSION_NAME ?? "1.0.0";
const VERSION_CODE_EPOCH_MS = Date.UTC(2026, 0, 1);
function resolveVersionCode(): number {
  const forced = process.env.WARDYOU_VERSION_CODE;
  if (forced) {
    const n = Number(forced);
    if (!Number.isInteger(n) || n < 1 || n > 2_100_000_000) {
      throw new Error(`WARDYOU_VERSION_CODE invalido: "${forced}" (inteiro entre 1 e 2100000000)`);
    }
    return n;
  }
  return Math.floor((Date.now() - VERSION_CODE_EPOCH_MS) / 60_000);
}

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "WardYou",
  slug: "wardyou",
  scheme: "wardyou",
  version: VERSION_NAME,
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  ios: {
    // Lancamento iOS reduzido so para iPhone: iPad exigiria screenshots e revisao
    // propria (docs/store/apple-app-store-readiness.md, AP-13).
    supportsTablet: false,
    bundleIdentifier: "com.wardyou.app",
    // Universal Links: https://app.wardyou.com/... opens the app (requires the
    // matching apple-app-site-association file hosted at that domain).
    associatedDomains: ["applinks:app.wardyou.com"],
    config: {
      googleMapsApiKey: iosMapsKey,
    },
    infoPlist: {
      // So "location": presenca/trajeto continuam em segundo plano (com o
      // indicador azul do sistema). Cada modo precisa de uso REAL (Apple 2.5.4):
      //  - "fetch": nada usa BackgroundFetch/BGAppRefresh (o unico
      //    registerTaskAsync e o do push silencioso, que e outro modo).
      //  - "audio": a sirene do antifurto e nativa no Android e o Modo Guarda nao
      //    existe no iOS; os sons restantes tocam em primeiro plano.
      //  - "remote-notification" tambem NAO entra: so serviria ao push silencioso
      //    (trip-resume/parental-sync), que o iOS nao entrega com o app encerrado.
      //    Entra junto com o emissor APNs, se esse push for usado
      //    (expo-notifications: enableBackgroundRemoteNotifications).
      UIBackgroundModes: IOS_BACKGROUND_MODES,
      // Permite o iOS escolher InfoPlist.strings por idioma do aparelho (plugin
      // withIosPermissionLocales). Sem o idioma na lista, cai no ingles.
      CFBundleAllowMixedLocalizations: true,
      CFBundleLocalizations: ["pt", "en", "es", "fr"],
    },
    // Privacy manifest (PrivacyInfo.xcprivacy). Mescla com o de cada SDK -- a Apple
    // nao le todos os manifestos de pods estaticos, entao as razoes dos
    // required-reason APIs abaixo sao a UNIAO dos PrivacyInfo.xcprivacy encontrados
    // em node_modules (react-native, boost/glog/Folly, expo-application,
    // expo-constants, expo-device, expo-file-system, expo-localization,
    // expo-notifications, expo-system-ui, expo-task-manager, react-native-maps).
    // Reconferir apos cada upgrade de SDK e ler os avisos ITMS-91053 do 1o build.
    privacyManifests: {
      // Nao ha rastreamento: sem SDK de anuncios/analytics/crash de terceiros
      // (revalidar se entrar Sentry/Crashlytics). Sem NSUserTrackingUsageDescription.
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyAccessedAPITypes: [
        // RN, Folly/glog, expo-application/-file-system, react-native-maps.
        { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryFileTimestamp", NSPrivacyAccessedAPITypeReasons: ["C617.1", "0A2A.1", "3B52.1"] },
        // RN (settings), expo-constants/-localization/-notifications/-system-ui/-task-manager.
        { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryUserDefaults", NSPrivacyAccessedAPITypeReasons: ["CA92.1"] },
        // boost (RN), expo-device.
        { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategorySystemBootTime", NSPrivacyAccessedAPITypeReasons: ["35F9.1"] },
        // expo-file-system (dependencia transitiva do expo).
        { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryDiskSpace", NSPrivacyAccessedAPITypeReasons: ["E174.1", "85F4.1"] },
      ],
      // Dados enviados ao servidor do WardYou (todos vinculados a conta, nenhum
      // para rastreamento, finalidade unica: funcionalidade do app). Derivado do
      // codigo e de docs/launch/02-lojas.md (AP-09/GP-32); manter igual aos
      // "rotulos de privacidade" do App Store Connect.
      NSPrivacyCollectedDataTypes: [
        // Posicao (membro e SOS), com consentimento; o servidor arredonda na leitura.
        { NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypePreciseLocation", NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"] },
        // Cadastro e perfil.
        { NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeName", NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"] },
        { NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeEmailAddress", NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"] },
        { NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypePhoneNumber", NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"] },
        // Foto de perfil (avatar).
        { NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypePhotosorVideos", NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"] },
        // Id da conta; id do aparelho e token de push.
        { NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeUserID", NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"] },
        { NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeDeviceID", NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"] },
        // Modo idoso: remedios e adesao.
        { NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeHealth", NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"] },
        // Tarefas, check-ins e o conteudo dos alertas de SOS.
        { NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeOtherUserContent", NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"] },
        // Nivel de bateria compartilhado com a familia junto da posicao.
        { NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeOtherDataTypes", NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false, NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"] },
      ],
    },
  },
  android: {
    package: "com.wardyou.app",
    versionCode: resolveVersionCode(),
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json",
    // Lets the app show the system "ignore battery optimizations" dialog so the
    // trip-tracking foreground service survives aggressive OEM power managers
    // (Xiaomi & co. kill optimized apps' services when the app is swiped away).
    permissions: ["android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS"],
    // Pulled in by plugin defaults (expo-audio, expo-image-picker, expo-sensors)
    // but never used: we only PLAY audio, pick avatars from the library (no
    // camera), and read the accelerometer (no step counter). A Play reviewer of
    // a monitoring app reads an unused microphone/camera as a red flag.
    // (Google Play readiness 2026-12-11, secao 2.2.) Cada bloqueio abaixo foi
    // provado sem uso por busca no codigo; `blockedPermissions` gera
    // `tools:node="remove"` no manifesto, entao vale tambem para a permissao que
    // chega pelo merge de uma biblioteca. Sobrevive ao prebuild.
    //
    // NAO bloqueadas de proposito:
    //  - MODIFY_AUDIO_SETTINGS: a sirene do antifurto (AppBlockSirenPlayer) faz
    //    setStreamVolume(STREAM_ALARM) + requestAudioFocus e o expo-audio a declara;
    //    nao ha como provar sem aparelho que o ROM nao a exige. Normal, sem formulario.
    //  - USE_FINGERPRINT: minSdk = 24 (< 28). No Android 7-8 o androidx.biometric
    //    cai no FingerprintManager, que exige USE_FINGERPRINT.
    blockedPermissions: [
      "android.permission.RECORD_AUDIO",
      "android.permission.CAMERA",
      "android.permission.ACTIVITY_RECOGNITION",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      // Nenhum servico usa o tipo mediaPlayback (a sirene e specialUse); sem
      // isto a Play Console pede justificativa de FGS de midia.
      "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
      // Vinha do expo-image-picker (e do expo-file-system, que o app nao usa).
      // A foto de perfil usa o seletor do sistema (launchImageLibraryAsync),
      // que nao precisa de permissao; pickAvatar.ts deixou de pedir a permissao
      // de midia no Android. Nenhuma outra leitura de armazenamento compartilhado.
      "android.permission.READ_EXTERNAL_STORAGE",
      // Vem do expo-network. O app so chama getNetworkStateAsync
      // (ConnectivityManager, ACCESS_NETWORK_STATE); so getIpAddressAsync
      // (nunca chamado) usa WifiManager.
      "android.permission.ACCESS_WIFI_STATE",
      // Permissoes de badge de icone de launcher, do me.leolin:ShortcutBadger
      // (via expo-notifications). O app nunca define contador de badge
      // (shouldSetBadge: false; nenhum setBadgeCountAsync), e o ponto de
      // notificacao do sistema nao precisa delas.
      "com.sec.android.provider.badge.permission.READ",
      "com.sec.android.provider.badge.permission.WRITE",
      "com.htc.launcher.permission.READ_SETTINGS",
      "com.htc.launcher.permission.UPDATE_SHORTCUT",
      "com.sonyericsson.home.permission.BROADCAST_BADGE",
      "com.sonymobile.home.permission.PROVIDER_INSERT_BADGE",
      "com.anddoes.launcher.permission.UPDATE_COUNT",
      "com.majeur.launcher.permission.UPDATE_BADGE",
      "com.huawei.android.launcher.permission.CHANGE_BADGE",
      "com.huawei.android.launcher.permission.READ_SETTINGS",
      "com.huawei.android.launcher.permission.WRITE_SETTINGS",
      "android.permission.READ_APP_BADGE",
      "com.oppo.launcher.permission.READ_SETTINGS",
      "com.oppo.launcher.permission.WRITE_SETTINGS",
      "me.everything.badger.permission.BADGE_COUNT_READ",
      "me.everything.badger.permission.BADGE_COUNT_WRITE",
    ],
    // App Links: verified https://app.wardyou.com/... deep links (requires the
    // assetlinks.json file hosted at that domain).
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [{ scheme: "https", host: "app.wardyou.com" }],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
    adaptiveIcon: {
      // White, not the brand navy: the official mark (Image/WardYou-icon.png) is a
      // blue shield + "W" drawn for a light background — on #0B1F33 the dark-blue
      // half of it loses almost all contrast and the shield reads as a smudge.
      backgroundColor: "#FFFFFF",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    config: {
      googleMaps: { apiKey: androidMapsKey },
    },
    predictiveBackGestureEnabled: false,
  },
  web: {
    bundler: "metro",
    output: "single",
    favicon: "./assets/favicon.png",
  },
  plugins: [
    "expo-router",
    // Assinatura de release (upload key), versionCode override e pin do CMake no
    // build.gradle gerado. Ver plugins/withReleaseSigning.js.
    "./plugins/withReleaseSigning",
    // Build de TESTE contra a API local (WARDYOU_LOCAL_API=1): cleartext so
    // para localhost. Sem a variavel, remove a liberacao. Ver o plugin.
    "./plugins/withLocalApiCleartext",
    // R8 (minify + shrinkResources) no release + regras de keep. Politica de
    // otimizacao de DEX da Play (2027-02-15). Ver plugins/withAndroidShrink.js.
    "./plugins/withAndroidShrink",
    // Patch local do expo-task-manager (entrega do JS das tarefas em segundo plano).
    // Ver patches/expo-task-manager/README.md e plugins/withExpoTaskManagerPatch.js.
    "./plugins/withExpoTaskManagerPatch",
    // Info.plist do iOS na forma final (allowlist de UIBackgroundModes, ATS sem
    // arbitrary loads). Declarado ANTES dos demais de proposito: mods rodam em
    // ordem inversa, entao este ve o resultado de todos. So iOS.
    ["./plugins/withIosStoreInfoPlist", { backgroundModes: IOS_BACKGROUND_MODES }],
    // Traducoes (en/es/fr/pt) das strings de permissao do iOS -> InfoPlist.strings.
    // So iOS; ver o plugin para o porque de nao usar o `locales` de topo.
    [
      "./plugins/withIosPermissionLocales",
      {
        locales: {
          pt: "./locales-ios/pt.json",
          en: "./locales-ios/en.json",
          es: "./locales-ios/es.json",
          fr: "./locales-ios/fr.json",
        },
      },
    ],
    // Biometric app lock + confirmacao de acoes sensiveis. iOS needs a Face ID
    // usage string (so iOS; padrao em portugues, o resto vem do plugin acima);
    // Android's USE_BIOMETRIC permission is added by the plugin.
    [
      "expo-local-authentication",
      { faceIDPermission: iosPt.ios.NSFaceIDUsageDescription },
    ],
    // Acelerometro cru (so o fallback de deteccao do antifurto, hoje escondido no
    // iOS): nao precisa de NSMotionUsageDescription. `motionPermission: false`
    // remove a string E compila fora o Pedometer (MOTION_PERMISSION no Podfile),
    // assim o binario nao referencia CoreMotion de atividade sem finalidade
    // declarada. So afeta o iOS.
    ["expo-sensors", { motionPermission: false }],
    "expo-localization",
    "expo-secure-store",
    "expo-web-browser",
    "expo-font",
    // Android NAO usa o servico de midia do expo-audio: a sirene do antifurto e
    // nativa (AppBlockSirenPlayer, FGS specialUse) e nada chama
    // setActiveForLockScreen. `enableBackgroundPlayback: false` tira da build
    // Android o AudioControlsService (FGS mediaPlayback) e a permissao
    // FOREGROUND_SERVICE_MEDIA_PLAYBACK -- um tipo de FGS a menos para declarar
    // na Play (GP-19). No iOS o modo de fundo "audio" deixou de existir (ver
    // UIBackgroundModes acima): sem Modo Guarda no iPhone nada toca com o app
    // em segundo plano.
    // `microphonePermission: false`: o app so TOCA audio; remove a string de
    // microfone do iOS (so iOS -- no Android o RECORD_AUDIO ja e bloqueado acima).
    ["expo-audio", { enableBackgroundPlayback: false, microphonePermission: false }],
    // Push notifications (adds POST_NOTIFICATIONS on Android 13+, notification
    // colour). Delivery is via our own FCM HTTP v1 sender, not Expo push.
    // `icon` generates the `notification_icon` drawable (white WardYou shield
    // silhouette) used as the status-bar small icon by our pushes AND by
    // expo-location's foreground-service notification (it prefers that
    // resource over the app icon, which rendered as a grey circle).
    ["expo-notifications", { icon: "./assets/notification-icon.png", color: "#1875BE" }],
    [
      "expo-splash-screen",
      {
        // Match the app's light background (`background` token #F4F7F8) so the
        // splash flows seamlessly into the first screen instead of flashing a
        // dark navy that clashes with the light UI.
        backgroundColor: "#F4F7F8",
        image: "./assets/splash-icon.png",
        imageWidth: 120,
      },
    ],
    [
      "expo-image-picker",
      {
        photosPermission: iosPt.ios.NSPhotoLibraryUsageDescription,
        // Foto de perfil vem so da biblioteca; nao ha camera nem microfone no
        // app. `false` tira as strings do iOS (e, no Android, so repete o bloqueio
        // de CAMERA/RECORD_AUDIO que `android.blockedPermissions` ja faz).
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
    [
      "expo-location",
      {
        // iOS: textos especificos (compartilhamento continuo com a familia,
        // trajetos, SOS), em portugues como padrao; en/es/fr em locales-ios/.
        locationAlwaysAndWhenInUsePermission: iosPt.ios.NSLocationAlwaysAndWhenInUseUsageDescription,
        locationAlwaysPermission: iosPt.ios.NSLocationAlwaysUsageDescription,
        locationWhenInUsePermission: iosPt.ios.NSLocationWhenInUseUsageDescription,
        // O app nao usa Motion & Fitness (so localizacao): sem string de movimento.
        motionUsagePermission: false,
        // Background + foreground service: needed so a shared trip keeps
        // broadcasting the member's location even when the app is closed
        // (Android runs a persistent-notification foreground location service).
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
});
