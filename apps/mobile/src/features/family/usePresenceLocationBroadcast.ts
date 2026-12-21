import { useCallback, useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import { useTranslation } from "react-i18next";
import { useMocks } from "@/lib/env";
import { useSession } from "@/stores/session";
import { useConsents } from "@/features/consent/queries";
import { useTrips } from "@/features/trips/queries";
import {
  getLocationPermissionLevel,
  type LocationPermissionLevel,
} from "@/services/location/locationService";
import { ensurePresenceLocationTracking } from "@/services/location/presenceLocationTracking";
import { shouldRunPresenceTracking } from "@/services/location/presenceTrackingRules";

/**
 * "A localização também deve estar disponível no mapa o tempo todo, a não
 * ser que o próprio membro desative dentro do WardYou" — pedido do fundador,
 * 2026-09-13. Até aqui NINGUÉM reportava posição fora de uma viagem: o mapa
 * da família só mostrava a posição de quando a pessoa tinha aberto o app por
 * último (ver o histórico em src/lib/staleness.ts). Este hook é a outra
 * metade — a de servidor (default-ON do LocationSharing) já foi feita em
 * apps/api/src/services/consentService.ts.
 *
 * Liga/desliga: puramente pelo autoconsentimento LocationSharing do próprio
 * dono do aparelho (`useConsents`, já default-ON no servidor até a pessoa
 * desligar). Não há nenhum outro jeito de ligar ou desligar isto — nem um
 * admin de família, nem uma viagem — porque a única ação capaz de mudar o
 * consentimento passa necessariamente por este mesmo app aberto, então
 * desligar o toggle em `app/consents.tsx` já é o instante em que
 * `ensurePresenceLocationTracking(false, …)` é chamado por este efeito
 * (invalidateQueries de ["consents"] no useSetConsent → refetch → este hook
 * re-renderiza com `consentActive=false` → efeito roda → tarefa OS parada).
 * A tarefa nativa TAMBÉM se autodesarma a cada disparo por segurança (ver o
 * guard no topo do callback em presenceLocationTracking.native.ts) — LGPD
 * espera que a COLETA pare, e depender só do app estar aberto no instante do
 * toggle seria um único ponto de falha para isso.
 *
 * Convivência com a viagem: enquanto há uma viagem ativa, a tarefa de
 * transmissão de viagem (useTripLocationBroadcast) já reporta a posição a
 * cada ~10s — 70×+ mais frequente que a cadência de presença (~12min) — via
 * seu PRÓPRIO foreground-service (`wardyou-trip-location-broadcast`). Rodar
 * as duas tarefas de localização em segundo plano ao mesmo tempo não teria
 * NENHUM ganho de atualidade (a de viagem já domina) e é um cenário nunca
 * testado neste projeto — duas chamadas concorrentes de
 * `Location.startLocationUpdatesAsync` com TASK_NAMEs diferentes, cada uma
 * pedindo seu próprio foreground service. Em vez de arriscar isso sem
 * aparelho para confirmar, a presença PAUSA (para de verdade, não só ignora)
 * sempre que `hasActiveTrip` é verdadeiro, e retoma sozinha quando a viagem
 * termina — ver `shouldRunPresenceTracking`. Por isso este hook só decide
 * depois que `tripsQuery` resolveu pelo menos uma vez (`tripsKnown`): agir
 * sobre uma lista de viagens ainda vazia por estar carregando poderia START
 * a presença um instante antes do hook de viagem descobrir que há, sim, uma
 * viagem ativa — a mesma cautela que useTripLocationBroadcast já toma para
 * não derrubar um rastreamento legítimo no cold start.
 *
 * SEM PROVA EM APARELHO (ver o relatório desta tarefa): esta é a mesma API
 * (`Location.startLocationUpdatesAsync` + `TaskManager.defineTask`) já
 * comprovada para a tarefa de viagem, mas com um TASK_NAME, cadência e
 * accuracy diferentes, e o cenário concreto "app killed, sem viagem, consentimento
 * ligado, aguardar ~12min" não foi validado neste ciclo.
 */
export function usePresenceLocationBroadcast() {
  const { t } = useTranslation();
  const status = useSession((s) => s.status);
  const enabled = !useMocks && status === "authenticated" && Platform.OS !== "web";

  const { data: consents = [] } = useConsents();
  const consentActive = consents.some((c) => c.type === "LocationSharing" && c.isActive);

  const tripsQuery = useTrips(enabled);
  const trips = tripsQuery.data ?? [];
  const tripsKnown = tripsQuery.isSuccess;
  // `sharing`: only a trip that is really transmitting replaces the presence task.
  const hasActiveTrip = trips.some((tr) => tr.sharing);

  // Reflete a permissão real do SO — mesmo padrão de app/consents.tsx.
  // NUNCA pede a permissão por conta própria (ver o porquê no topo de
  // presenceTrackingRules.ts): só mede o que já foi concedido.
  const [permission, setPermission] = useState<LocationPermissionLevel | null>(null);
  const refreshPermission = useCallback(() => {
    if (Platform.OS === "web") return;
    getLocationPermissionLevel().then(setPermission).catch(() => {});
  }, []);
  useEffect(() => {
    if (!enabled) return;
    refreshPermission();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") refreshPermission();
    });
    return () => sub.remove();
  }, [enabled, refreshPermission]);

  useEffect(() => {
    if (!enabled || !tripsKnown) return;
    const shouldRun = shouldRunPresenceTracking({
      enabled,
      consentActive,
      permission,
      hasActiveTrip,
    });
    ensurePresenceLocationTracking(shouldRun, {
      title: t("family.presenceTracking.notificationTitle"),
      body: t("family.presenceTracking.notificationBody"),
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, tripsKnown, hasActiveTrip, consentActive, permission]);
}
