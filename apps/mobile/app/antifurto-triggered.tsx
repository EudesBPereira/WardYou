import { useEffect } from "react";
import { router, useLocalSearchParams } from "expo-router";
import * as AppBlock from "@modules/app-block";
import { grantNativeTrigger } from "@/features/sos/nativeTriggerGrant";

/**
 * Landing route for `wardyou://antifurto-triggered?at=<epochMs>&n=<nonce>`,
 * fired by the NATIVE antifurto detector (AppBlockAntifurtoService, Fase 2 —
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
 *
 * ORIGIN CHECK (E16 / 06 A3): `wardyou://` is a public scheme — a web page, an
 * SMS or another app can open this exact URL, and before this check that
 * raised a false SOS to the whole family and locked the owner's screen. The
 * link is now only honoured if it carries the one-time token `n` that the
 * native detector minted when it REALLY triggered (random, short-lived, single
 * use; see AppBlockPrefs.consumeAntifurtoNonce). No/forged/expired/reused
 * token: nothing is fired, the user lands on the normal home.
 */
export default function AntifurtoTriggeredRoute() {
  const params = useLocalSearchParams<{ at?: string; n?: string }>();

  useEffect(() => {
    const nonce = typeof params.n === "string" ? params.n : null;
    if (!AppBlock.consumeAntifurtoNonce(nonce)) {
      AppBlock.nativeLog("wardyou-antifurto", "deep link antifurto-triggered REJEITADO (sem nonce valido)");
      router.dismissTo("/(tabs)" as never);
      return;
    }
    const at = params.at ?? String(Date.now());
    // /sos so honra `nativeTriggeredAt` se esta concessao existir (ver
    // nativeTriggerGrant.ts): impede que um link wardyou:///sos?... va direto.
    grantNativeTrigger(at);
    // dismissTo, nao replace: replace empilhava OUTRA copia das abas, com outra
    // tela de SOS e outro alarme, e o dono precisava do PIN duas vezes.
    router.dismissTo({ pathname: "/sos", params: { nativeTriggeredAt: at } } as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
