import Constants from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";
import type { DiagnosticsInput } from "./reportMailto";

/** "1.0.0 (123456)": versionName + build (versionCode no Android). */
export function appVersionLabel(): string {
  const cfg = Constants.expoConfig;
  const version = cfg?.version ?? "?";
  const build = Platform.OS === "android" ? cfg?.android?.versionCode : cfg?.ios?.buildNumber;
  return build ? `${version} (${build})` : version;
}

/** Diagnostico NAO sensivel para o e-mail de suporte. Nada de usuario/conta. */
export function collectDiagnostics(language: string, role: string): DiagnosticsInput {
  const osName = Device.osName ?? Platform.OS;
  const osVersion = Device.osVersion ?? String(Platform.Version);
  const model = [Device.manufacturer, Device.modelName].filter(Boolean).join(" ").trim();
  return {
    appVersion: appVersionLabel(),
    os: `${osName} ${osVersion}`,
    device: model || null,
    language,
    role,
  };
}
