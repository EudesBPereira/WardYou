import { useEffect } from "react";
import { Linking, Platform } from "react-native";
import { router } from "expo-router";
import { deepLinkPath } from "@/lib/deepLinkPath";
import { isTabRoute } from "@/services/push/pushRoutes";
import { openTab } from "./openTab";

/**
 * Android: closing WardYou with "back" destroys the screen but often keeps the
 * process. On the next open expo-router restores the LAST screen and ignores the
 * link that opened the app (`useStore` prefers the saved state). Measured on
 * 2026-12-21: the anti-theft siren was ringing and the owner landed on the home
 * tab, with no button to silence it. So on every opening after the first one of
 * this process we apply the link ourselves.
 */
let openings = 0;
let pending = false;

/** Call once per root mount, during render (before the navigator mounts). */
export function noteRootMount(): void {
  openings += 1;
  pending = Platform.OS === "android" && openings > 1;
}

/** Mount next to the navigator. */
export function useRelaunchLink(): void {
  useEffect(() => {
    if (!pending) return;
    pending = false;
    Linking.getInitialURL()
      .then((url) => {
        const path = deepLinkPath(url);
        if (!path) return;
        if (isTabRoute(path)) openTab(path);
        else router.navigate(path as never);
      })
      .catch(() => {});
  }, []);
}
