import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import * as AppBlock from "@modules/app-block";
import { openTab } from "@/services/navigation/openTab";
import { grantNativeTrigger } from "./nativeTriggerGrant";

/** Written by the alarm overlay and by "Testar sirene" (app/(tabs)/sos.tsx). */
export const sirenScreen = { alarmVisible: false, testing: false };

/** Far enough in the past that the "cancel without PIN" window is over. */
const GRACE_IS_OVER_MS = 60_000;

/**
 * Siren ringing = the screen that silences it must be reachable. Normally the
 * native link opens it; this covers every way of losing that link (opened by the
 * icon, slow cold start, activity recreated). Without it the owner is left with a
 * phone screaming at full volume and no button.
 */
export function useSirenGuard(): void {
  useEffect(() => {
    if (Platform.OS !== "android") return undefined;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const check = () => {
      if (sirenScreen.alarmVisible || sirenScreen.testing || AppBlock.isRinging() || !AppBlock.isSirenPlaying()) return;
      AppBlock.nativeLog("wardyou-antifurto", "sirene tocando sem a tela do alarme -- abrindo agora");
      const at = String(Date.now() - GRACE_IS_OVER_MS);
      grantNativeTrigger(at);
      openTab({ pathname: "/sos", params: { nativeTriggeredAt: at } });
    };
    const schedule = () => {
      timers.forEach(clearTimeout);
      // Twice: the link may still be on its way, and the siren waits 5 s to start.
      timers = [1_500, 7_000].map((ms) => setTimeout(check, ms));
    };
    schedule();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") schedule();
    });
    return () => {
      timers.forEach(clearTimeout);
      sub.remove();
    };
  }, []);
}
