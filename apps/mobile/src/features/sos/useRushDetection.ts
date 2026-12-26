import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { Accelerometer } from "expo-sensors";
import { createSnatchDetector } from "./snatchDetector";

// Same pace as the native Android detector (~16 readings per second).
const UPDATE_INTERVAL_MS = 60;
const COOLDOWN_MS = 5_000;

/**
 * Antifurto Fase 1 (see docs/antifurto.md), iOS-only since 2026-09-13.
 *
 * Originally ran on Android too, but its own doc comment already admitted
 * the fatal flaw: "Foreground-only — expo-sensors doesn't run with the
 * screen off or the app backgrounded". In an actual theft the phone is in a
 * pocket with the screen off — exactly the case this could never detect, so
 * the feature practically never fired for the one scenario it exists for
 * (field bug reported 2026-09-13).
 *
 * Android now has AppBlockAntifurtoService (see
 * apps/mobile/modules/app-block/android/.../AppBlockAntifurtoService.kt): a
 * native foreground service that watches the accelerometer on its own,
 * independent of the JS runtime, armed via AppBlock.setAntifurtoArmed() (see
 * sos.tsx) whenever the "Modo Guarda" toggle changes. That is now the ONLY
 * detector on Android — running this hook there too would double-detect the
 * same shake (siren armed twice, screen re-locked, and a real risk of a
 * duplicate SOS). iOS has no such native module yet (no AccessibilityService,
 * no screen-lock path — see AntifurtoAlarmOverlay.tsx), so it keeps this
 * foreground-only JS fallback, same limits as before, until iOS gets its own
 * native path.
 *
 * FIXED 2026-12-26: one single reading above 2.2G fired the siren, so putting the
 * phone down was enough. It now follows the Android rule (snatchDetector.ts).
 * Not yet tried on a real iPhone.
 */
export function useRushDetection(armed: boolean, onDetected: () => void) {
  const lastTriggerRef = useRef(0);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  useEffect(() => {
    if (!armed || Platform.OS !== "ios") return;
    Accelerometer.setUpdateInterval(UPDATE_INTERVAL_MS);
    const detect = createSnatchDetector();
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const magnitude = Math.sqrt(x * x + y * y + z * z);
      const now = Date.now();
      if (detect(now, magnitude) === "snatch" && now - lastTriggerRef.current > COOLDOWN_MS) {
        lastTriggerRef.current = now;
        onDetectedRef.current();
      }
    });
    return () => sub.remove();
  }, [armed]);
}
