import { useEffect } from "react";
import { router, useLocalSearchParams } from "expo-router";

/**
 * Landing route for `wardyou://antifurto-triggered?at=<epochMs>`, fired by
 * the NATIVE antifurto detector (AppBlockAntifurtoService, Fase 2 —
 * 2026-09-13 field fix) when it detects a snatch with the app closed and the
 * screen off. Same mechanism as `app/blocked.tsx` (full-screen-intent
 * notification bringing MainActivity forward via a deep link) — see that
 * file for the precedent.
 *
 * The native side has ALREADY locked the screen and armed the siren (its own
 * wall-clock timer, running with zero JS involvement — see
 * AppBlockSirenPlayer.kt) by the time this route mounts. This route's only
 * job is to hand the detection instant off to the SOS screen, which is the
 * only place with a network connection and an auth token to actually fire
 * the alert. It forwards `at` as a query param instead of duplicating any
 * state in a store, so the SOS screen's own effect (see app/(tabs)/sos.tsx)
 * can pick it up with a plain useLocalSearchParams — no new global state.
 */
export default function AntifurtoTriggeredRoute() {
  const params = useLocalSearchParams<{ at?: string }>();

  useEffect(() => {
    router.replace({ pathname: "/sos", params: { nativeTriggeredAt: params.at ?? String(Date.now()) } } as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
