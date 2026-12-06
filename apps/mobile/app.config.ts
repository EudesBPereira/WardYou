import type { ExpoConfig, ConfigContext } from "expo/config";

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
    supportsTablet: true,
    bundleIdentifier: "com.wardyou.app",
    // Universal Links: https://app.wardyou.com/... opens the app (requires the
    // matching apple-app-site-association file hosted at that domain).
    associatedDomains: ["applinks:app.wardyou.com"],
    config: {
      googleMapsApiKey: iosMapsKey,
    },
    infoPlist: {
      // Keep broadcasting trip location while the app is backgrounded/closed.
      UIBackgroundModes: ["location", "fetch", "audio"],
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
    // READ_EXTERNAL_STORAGE stays: pickAvatar asks for it on Android < 13.
    blockedPermissions: [
      "android.permission.RECORD_AUDIO",
      "android.permission.CAMERA",
      "android.permission.ACTIVITY_RECOGNITION",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      // Nenhum servico usa o tipo mediaPlayback (a sirene e specialUse); sem
      // isto a Play Console pede justificativa de FGS de midia.
      "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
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
    // Biometric app lock + SOS/antifurto dismiss. iOS needs a Face ID usage
    // string; Android's USE_BIOMETRIC permission is added by the plugin.
    [
      "expo-local-authentication",
      { faceIDPermission: "WardYou usa o Face ID para desbloquear o app e desligar o alarme antifurto." },
    ],
    "expo-localization",
    "expo-secure-store",
    "expo-web-browser",
    "expo-font",
    // Android NAO usa o servico de midia do expo-audio: a sirene do antifurto e
    // nativa (AppBlockSirenPlayer, FGS specialUse) e nada chama
    // setActiveForLockScreen. `enableBackgroundPlayback: false` tira da build
    // Android o AudioControlsService (FGS mediaPlayback) e a permissao
    // FOREGROUND_SERVICE_MEDIA_PLAYBACK -- um tipo de FGS a menos para declarar
    // na Play (GP-19). O iOS segue com audio em segundo plano: o "audio" foi
    // posto em UIBackgroundModes acima, a mao, porque o plugin so o poe quando
    // esta opcao e true.
    ["expo-audio", { enableBackgroundPlayback: false }],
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
        photosPermission:
          "WardYou uses your photos so you can set a profile picture that your family sees on the map.",
      },
    ],
    [
      "expo-location",
      {
        locationAlwaysAndWhenInUsePermission:
          "WardYou uses your location to share it with your family during trips and emergencies.",
        locationWhenInUsePermission:
          "WardYou uses your location to share it with your family during trips and emergencies.",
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
