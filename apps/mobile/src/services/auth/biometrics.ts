import { AppState, Platform } from "react-native";

// Thin wrapper over expo-local-authentication, loaded lazily so the web bundle
// never pulls the native module. Every call is best-effort and resolves to a
// safe default (never throws) — a device without biometrics simply reports it
// as unavailable and the app falls back to whatever it did before.

export interface BiometricSupport {
  /** Hardware present AND at least one fingerprint/face enrolled. */
  available: boolean;
  /** "fingerprint" | "face" | "iris" | "biometric" — for copy/icon choice. */
  kind: "fingerprint" | "face" | "iris" | "biometric";
}

export async function getBiometricSupport(): Promise<BiometricSupport> {
  if (Platform.OS === "web") return { available: false, kind: "biometric" };
  try {
    const LA = require("expo-local-authentication");
    const hasHardware = await LA.hasHardwareAsync();
    const enrolled = await LA.isEnrolledAsync();
    let kind: BiometricSupport["kind"] = "biometric";
    try {
      const types = await LA.supportedAuthenticationTypesAsync();
      if (types.includes(LA.AuthenticationType.FACIAL_RECOGNITION)) kind = "face";
      else if (types.includes(LA.AuthenticationType.FINGERPRINT)) kind = "fingerprint";
      else if (types.includes(LA.AuthenticationType.IRIS)) kind = "iris";
    } catch {
      /* keep the generic kind */
    }
    return { available: !!hasHardware && !!enrolled, kind };
  } catch {
    return { available: false, kind: "biometric" };
  }
}

/**
 * Whether this device can authenticate the owner AT ALL — biometrics enrolled
 * OR a screen lock (PIN/pattern/password) set. `getBiometricSupport` only
 * covers biometrics; this also catches "no fingerprint but has a lock screen",
 * which the OS prompt accepts because `disableDeviceFallback` is false.
 *
 * Usado por `confirmSensitive` para distinguir "o usuario cancelou" de "este
 * aparelho nao tem como autenticar ninguem" — no segundo caso exigir
 * autenticacao trancaria o dono para fora do proprio app.
 */
export async function hasDeviceAuth(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    const LA = require("expo-local-authentication");
    const level = await LA.getEnrolledLevelAsync();
    return level !== LA.SecurityLevel.NONE;
  } catch {
    return false;
  }
}

/**
 * Teto para a promessa do prompt do SO. O proprio prompt do Android expira
 * sozinho em ~30s e resolve; este limite so existe para o caso em que ele
 * NAO resolve nunca.
 *
 * Isso acontece de verdade: o `BiometricPrompt` do Android nao sobe se a
 * activity ainda nao estiver resumed, e quando ele nao sobe a promessa do
 * expo-local-authentication fica pendente para sempre. Visto em campo no
 * aparelho do responsavel (POCO, 2026-09-11): a tela "WardYou bloqueado"
 * ficou com o spinner girando sem que NENHUM BiometricPrompt aparecesse no
 * logcat -- quem chamou ficou esperando uma resposta que jamais viria.
 */
const PROMPT_TIMEOUT_MS = 60_000;

/**
 * The native attempt that has not answered yet, if any.
 *
 * When Android refuses the sheet in silence ("Unable to start authentication.
 * Called after onSaveInstanceState()", e.g. the app lock asking with the screen
 * off), expo-local-authentication never answers AND keeps `isAuthenticating` on:
 * from then on every authenticateAsync returns without showing anything. Seen on
 * 2026-12-21 with the anti-theft siren on: the owner tapped "turn off" and no PIN
 * sheet ever came. `cancelAuthenticate` clears that flag, so every new attempt
 * drops a stuck one first - here, for all callers, not one screen at a time.
 */
let pendingAttempt: object | null = null;

/**
 * Prompt for the user's biometric (or device credential fallback). Resolves
 * true only on a confirmed success. `promptMessage` is shown by the OS sheet.
 */
export async function authenticateBiometric(promptMessage: string): Promise<boolean> {
  if (Platform.OS === "web") return false;
  // Nobody can answer a sheet in the background, and asking is what gets it stuck.
  if (AppState.currentState === "background") return false;
  try {
    const LA = require("expo-local-authentication");
    if (pendingAttempt) {
      await LA.cancelAuthenticate?.();
      // A sheet that WAS open reports its cancellation asynchronously; let it
      // land before the new attempt, or it would answer for it.
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const attempt = {};
    pendingAttempt = attempt;
    const native = LA.authenticateAsync({
      promptMessage,
      // Fall back to the device PIN/pattern if biometrics fail repeatedly, so
      // the owner is never permanently locked out of their own app.
      disableDeviceFallback: false,
      cancelLabel: undefined,
    }).finally(() => {
      if (pendingAttempt === attempt) pendingAttempt = null;
    });
    const res = await Promise.race([
      native,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), PROMPT_TIMEOUT_MS)),
    ]);
    // `null` = estourou o teto acima. Tratado como "nao autenticou", nunca
    // como sucesso: no pior caso o usuario tenta de novo; liberar por timeout
    // transformaria uma falha do SO em furo de seguranca.
    return !!res?.success;
  } catch {
    return false;
  }
}
