import "../global.css";
import "@/i18n";
// Side-effect import: registra a tarefa de localizacao em segundo plano.
//
// Este import NAO e mais o registro autoritativo -- quem registra cedo o
// bastante e `index.js`, o ponto de entrada real (ver o comentario longo la:
// um modulo de rota como este so e avaliado durante o primeiro render, tarde
// demais para a chave headless do expo-task-manager). Mantido de proposito
// como rede de seguranca: e idempotente (cache de modulo do Metro) e protege
// o caso de alguem reapontar o `main` do package.json sem saber por que ele
// mudou.
import "@/services/location/tripLocationTracking";
import "@/services/location/presenceLocationTracking";

import { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreenNative from "expo-splash-screen";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFonts, Sora_600SemiBold, Sora_700Bold } from "@expo-google-fonts/sora";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from "@expo-google-fonts/inter";
import { JetBrainsMono_500Medium } from "@expo-google-fonts/jetbrains-mono";
import i18n, { loadPersistedLanguage } from "@/i18n";
import { useSession } from "@/stores/session";
import { useOnboardingStore } from "@/stores/onboarding";
import { useAntifurtoRemoteSync } from "@/features/sos/antifurtoRemote";
import { useSirenGuard } from "@/features/sos/useSirenGuard";
import { noteCurrentRoute } from "@/services/navigation/openTab";
import { noteRootMount, useRelaunchLink } from "@/services/navigation/useRelaunchLink";
import { useAppLock } from "@/stores/appLock";
import { useAntifurtoStore } from "@/stores/antifurto";
import { AppLockGate } from "@/components/AppLockGate";
import { useRealtimeSync } from "@/services/realtime/useRealtimeSync";
import { useConsumePendingInvite } from "@/features/family/useConsumePendingInvite";
import { useConsumePendingTripInvite } from "@/features/trips/useConsumePendingTripInvite";
import { useConsentGateTarget } from "@/features/consent/useConsentGate";
import { useTripLocationBroadcast } from "@/features/trips/useTripLocationBroadcast";
import { usePresenceLocationBroadcast } from "@/features/family/usePresenceLocationBroadcast";
import { useGeofenceSync } from "@/features/zones/useGeofenceSync";
import { usePushRegistration } from "@/services/push/usePushRegistration";
import { DisclosureHost } from "@/features/disclosure/DisclosureHost";
import { useAppBlockRequests } from "@/features/parental/useAppBlockRequests";
import { useMyProfile } from "@/features/profile/queries";
import { releaseIfNoLongerChildPhone } from "@/features/parental/enforcement";
import { restoreLastProfile } from "@/features/profile/lastProfile";
import { useConnection } from "@/stores/connection";
import { ApiError } from "@/services/api/client";
import { ConnectionBanner } from "@/components/ConnectionBanner";
import { wireQueryToAppLifecycle } from "@/lib/queryFocus";

SplashScreenNative.preventAutoHideAsync().catch(() => {});

// No React Native o TanStack nao tem `window`, entao `refetchOnWindowFocus` e
// `refetchOnReconnect` ficam inertes sem esta ponte. Ver `lib/queryFocus.ts`.
wireQueryToAppLifecycle();

// O `queryCache` alimenta a faixa global de erro (ConnectionBanner). Sem ele,
// uma query que falha deixa `data` undefined, o default do destructuring (`= []`)
// assume e a tela mostra o ESTADO VAZIO — uma falha de rede vira "Nenhuma zona
// cadastrada". Ver `stores/connection.ts`.
const queryClient = new QueryClient({
  queryCache: new QueryCache({
    // 4xx = o servidor RESPONDEU e recusou (ex.: 403 ELDER_CONSENT_REQUIRED
    // enquanto o idoso nao aceitou). Nao e falha de conexao: quem trata e a
    // tela. Acender a faixa aqui ensinaria o usuario a ignora-la.
    onError: (error) => {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) return;
      useConnection.getState().setHasError(true);
    },
    onSuccess: () => useConnection.getState().setHasError(false),
  }),
  mutationCache: new MutationCache({
    // Hooks marked with `meta: { tellFailure: true }` have no handler of their
    // own. Without this a failed "block app" just flipped back, with no word.
    // 409 = someone else already decided; the list refreshes and shows it.
    onError: (error, _vars, _ctx, mutation) => {
      if (!mutation.meta?.tellFailure) return;
      if (error instanceof ApiError && error.status === 409) return;
      Alert.alert(i18n.t("common.notSavedTitle"), i18n.t("common.notSaved"));
    },
  }),
  defaultOptions: {
    // The default ("online") PAUSES a mutation while the phone looks offline:
    // no error, an optimistic switch that stays on, and the change lost if the
    // app closes. An SOS would sit in "sending". Fail at once and say so.
    mutations: { networkMode: "always" },
    queries: {
      // Same reason: a paused query is neither loading nor failed, so the
      // screen showed "nothing here" instead of the connection banner.
      networkMode: "always",
      retry: 2,
      staleTime: 30_000,
      // So passam a valer com o `wireQueryToAppLifecycle` acima.
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
  },
});

// As chaves de query NAO levam o userId (["profile","me"], ["family",...]). Sem
// isto, logout + login de OUTRA conta no mesmo aparelho mostrava o perfil e a
// familia da conta anterior (profile tem staleTime de 5 min, entao nem refazia
// a busca) e o AuthGate roteava pelo appProfile errado. Qualquer troca de
// usuario -- inclusive sair (userId -> undefined) -- descarta o cache inteiro.
useSession.subscribe((state, prev) => {
  if (state.session?.userId !== prev.session?.userId) queryClient.clear();
});

// Safety net only: if a read from SecureStore ever wedges, don't hold the user
// on the splash forever — fall through to the app (AuthGate handles a missing
// session by routing to login).
const BOOT_TIMEOUT_MS = 5000;

/**
 * Redirect between the (auth) group, the first-login onboarding/pending
 * screens, and the app based on session status + the server-derived app
 * profile. A freshly registered account (no family membership yet) or one
 * still awaiting an admin's approval must NEVER land on the full adult tabs —
 * that was the bug where a child's phone looked identical to the parent's.
 */
function AuthGate() {
  const status = useSession((s) => s.status);
  const segments = useSegments();
  const router = useRouter();
  useRealtimeSync();
  useConsumePendingInvite();
  useConsumePendingTripInvite();
  useTripLocationBroadcast();
  usePresenceLocationBroadcast();
  // Alertas de zona pela Geofencing API (independente do FGS de presenca).
  useGeofenceSync();
  usePushRegistration();
  useAppBlockRequests();
  useAntifurtoRemoteSync();
  useEffect(() => noteCurrentRoute(segments[0]), [segments]);
  useRelaunchLink();
  useSirenGuard();

  const { data: profile, isLoading: profileLoading } = useMyProfile();
  const onboardingHydrated = useOnboardingStore((s) => s.hydrated);
  const modeByUserId = useOnboardingStore((s) => s.modeByUserId);
  // D6/E8: idoso decide o proprio consentimento; crianca ve o aviso do que o responsavel ve.
  const consentGate = useConsentGateTarget();

  // A phone that carried a child's rules and is no longer a child's phone.
  useEffect(() => {
    if (status !== "authenticated" || !profile) return;
    void releaseIfNoLongerChildPhone(profile.userId, profile.appProfile);
  }, [status, profile]);

  useEffect(() => {
    if (status === "loading") return;
    const inAuthGroup = segments[0] === "(auth)";

    if (status === "unauthenticated") {
      // Links de convite (join/*, travel/invite/*) guardam o codigo e mandam a
      // pessoa para o CADASTRO por conta propria (E7); nao competir com isso.
      const seg = segments as string[];
      const onInviteLanding = seg[0] === "join" || (seg[0] === "travel" && seg[1] === "invite");
      if (!inAuthGroup && !onInviteLanding) router.replace("/(auth)/login");
      return;
    }

    if (inAuthGroup) {
      router.dismissTo("/(tabs)");
      return;
    }

    // Wait for the profile + local ack flag before deciding — avoids a flash
    // redirect into onboarding/pending while the first fetch is in flight.
    if (!profile || profileLoading || !onboardingHydrated) return;

    const firstSegment = segments[0] as string;
    const inOnboarding = firstSegment === "onboarding";
    const inPending = firstSegment === "pending-approval";
    const acknowledgedAdult = !!modeByUserId[profile.userId];
    const inAcceptTerms = firstSegment === "accept-terms";

    // Antes de tudo: conta sem aceite de Termos (nasceu pelo login Google, que
    // pula o formulario de cadastro) nao entra em nada -- nem onboarding.
    if (profile.termsAccepted === false) {
      if (!inAcceptTerms) router.replace("/accept-terms" as never);
      return;
    }

    if (profile.appProfile === "pending") {
      if (!inPending) router.replace("/pending-approval" as never);
      return;
    }
    if (profile.appProfile === "onboarding" && !acknowledgedAdult) {
      if (!inOnboarding) router.replace("/onboarding" as never);
      return;
    }
    if (consentGate) {
      if (firstSegment !== consentGate.slice(1)) router.replace(consentGate as never);
      return;
    }
    if (inOnboarding || inPending || inAcceptTerms) {
      router.dismissTo("/(tabs)");
    }
  }, [status, segments, router, profile, profileLoading, onboardingHydrated, modeByUserId, consentGate]);

  return <Stack screenOptions={{ headerShown: false }} />;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Sora_600SemiBold,
    Sora_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    JetBrainsMono_500Medium,
  });
  // Boot gates on *real* progress, not a timer: the persisted session and the
  // onboarding flag actually rehydrated. Reading SecureStore takes milliseconds,
  // so this is effectively instant — the old fixed 1.8s "Restoring session"
  // screen was pure theater (its progress bar animated on a clock, not on work).
  const sessionHydrated = useSession((s) => s.status) !== "loading";
  const onboardingHydrated = useOnboardingStore((s) => s.hydrated);
  const [bootTimedOut, setBootTimedOut] = useState(false);
  useState(noteRootMount);

  useEffect(() => {
    loadPersistedLanguage();
    useSession.getState().hydrate().then(() => restoreLastProfile(queryClient));
    useOnboardingStore.getState().hydrate();
    useAppLock.getState().hydrate();
    // O antifurto tambem: hydrate() espelha o estado "armado" para as prefs
    // NATIVAS, que sao o que liga o AppBlockAntifurtoService. Precisa acontecer
    // na abertura do app, nao na aba de SOS -- ate 2026-09-13 esse espelho
    // vivia dentro de app/(tabs)/sos.tsx, entao quem tinha o Modo Guarda
    // armado e nao passasse por aquela aba ficava com o toggle dizendo LIGADO
    // e NENHUM detector rodando. Mesmo defeito da varredura de SOS vencido,
    // que so acontecia na mesma aba.
    useAntifurtoStore.getState().hydrate();
    const timer = setTimeout(() => setBootTimedOut(true), BOOT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  const fontsReady = fontsLoaded || fontError;
  const ready = (fontsReady && sessionHydrated && onboardingHydrated) || bootTimedOut;

  // Hold the *native* splash (already the product background, #F4F7F8) until
  // we're actually ready. Hiding it as soon as the fonts loaded is what exposed
  // a second, navy JS splash underneath — the light→navy→light jump.
  useEffect(() => {
    if (ready) SplashScreenNative.hideAsync().catch(() => {});
  }, [ready]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar style="dark" />
          {/* Not ready yet: just the product background under the native splash
              — no second branded screen to flash through. */}
          {ready ? (
            <View className="flex-1">
              <ConnectionBanner />
              <AppLockGate>
                <AuthGate />
              </AppLockGate>
              {/* Tela cheia unica de divulgacao/guia/priming (E2). Fora do
                  AppLockGate de proposito: ela so e chamada por gestos do
                  usuario com o app ja destravado, e precisa cobrir qualquer
                  rota. */}
              <DisclosureHost />
            </View>
          ) : (
            <View className="flex-1 bg-background" />
          )}
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
