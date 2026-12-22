import { useEffect } from "react";
import { AppState, Platform, Vibration } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { env, useMocks } from "@/lib/env";
import { useSession } from "@/stores/session";
import { refreshSession } from "@/services/api/client";
import { connectRealtime, disconnectRealtime, isRealtimeConnected, type RealtimeHandlers } from "./realtimeService";
import { fullParentalSync } from "@/features/parental/enforcement";
import { useSosAckStore } from "@/features/sos/ackStore";

// Long, insistent buzz (Uber-style "driver arriving") so a family SOS grabs
// attention even with the phone on the table. Android honours the full
// pattern; iOS collapses it to its fixed vibration.
const SOS_VIBRATION_PATTERN = [0, 600, 250, 600, 250, 800, 250, 800];

/**
 * Connects to the realtime server while authenticated and refreshes the
 * relevant React Query caches when the backend pushes an event, so pending
 * lists / maps stay live without manual refresh. Mount once near the app root.
 */
export function useRealtimeSync() {
  const qc = useQueryClient();
  const status = useSession((s) => s.status);
  const token = useSession((s) => s.session?.accessToken);

  useEffect(() => {
    if (useMocks || status !== "authenticated" || !token) return;

    const invalidate = (keys: string[][]) => keys.forEach((queryKey) => qc.invalidateQueries({ queryKey }));

    const handlers: RealtimeHandlers = {
      ExtraTimeRequested: () =>
        invalidate([["parental", "extra-time", "pending"], ["parental", "children"], ["parental", "requests"]]),
      // Child asked for a blocked app on the blocked screen — the pending card
      // on the guardian's screens picks it up immediately (push is the alert).
      AppAccessRequested: () =>
        invalidate([["parental", "children"], ["parental", "apps"], ["parental", "requests"]]),
      // Guardian decided elsewhere (other device) — keep the card in sync.
      AppAccessDecided: () => invalidate([["parental", "requests"], ["parental", "my-status"]]),
      // The child device's AccessibilityService flipped off (tamper/OEM kill) —
      // guardian's child detail shows the protection state from these queries.
      ChildProtectionChanged: () => invalidate([["parental", "children"]]),
      // A crianca instalou app(s) novo(s): a lista de apps do responsavel ja
      // mostra a regra nova (o push e o alerta).
      ChildAppsDiscovered: () => invalidate([["parental", "children"], ["parental", "apps"]]),
      // Children get their day budget refreshed the moment a guardian decides.
      // Also reaches every guardian: the one who did not decide drops the stale card.
      ExtraTimeDecided: () =>
        invalidate([["parental", "extra-time", "pending"], ["parental", "my-status"], ["parental", "children"], ["parental", "requests"]]),
      // A guardian just created a task — the child's task list refreshes live.
      TaskCreated: () => invalidate([["parental", "my-tasks"], ["parental", "my-status"]]),
      TaskCompletionPending: () => invalidate([["parental", "completions", "pending"]]),
      // Also reaches every guardian: the pending card goes away and the child's score updates.
      TaskReviewed: () =>
        invalidate([["parental", "completions", "pending"], ["parental", "tasks"], ["parental", "my-tasks"], ["parental", "my-status"]]),
      PolicyUpdated: () => invalidate([["parental", "policy"], ["parental", "children"], ["parental", "my-status"]]),
      // Child device: apply the guardian's change in seconds, not on the next
      // 60s tick. Android-only no-op elsewhere; fire-and-forget.
      ParentalPolicyChanged: () => {
        invalidate([["parental"]]);
        const userId = useSession.getState().session?.userId;
        if (userId) void fullParentalSync(userId);
      },
      ZoneTransition: () => invalidate([["zones"], ["family", "map"]]),
      // A guardian created/edited/deleted a zone: refetching ["zones"] also
      // re-runs useGeofenceSync, which re-registers this device's geofences.
      ZonesChanged: () => invalidate([["zones"]]),
      // Posicao nova de um membro. O servidor ja aplica throttle (15s) e o gate
      // de consentimento, entao aqui basta refazer o mapa. Sem este evento o
      // mapa exibia "Ao vivo" e so atualizava na montagem da tela.
      LocationUpdated: () => invalidate([["family", "map"]]),
      TravelLocationUpdated: (payload) => {
        const tripId = (payload as { travelGroupId?: string } | null)?.travelGroupId;
        invalidate(tripId ? [["trips", tripId, "map"]] : [["trips"]]);
      },
      // Trip lifecycle: refreshing ["trips"] also re-runs useTripLocationBroadcast,
      // so this member's device starts/stops its own broadcasting immediately —
      // joining, closing or leaving no longer waits for the next app open.
      TravelMembersChanged: () => invalidate([["trips"]]),
      TravelClosed: () => invalidate([["trips"]]),
      SosTriggered: (payload) => {
        invalidate([["sos"], ["family", "map"]]);
        // Attention buzz only on the RECEIVING family members' phones — the
        // triggerer's own device (also in the family room) stays quiet, same
        // as the push path (the API already excludes them there).
        const triggeredBy = (payload as { userId?: string } | null)?.userId;
        const myUserId = useSession.getState().session?.userId;
        if (Platform.OS !== "web" && triggeredBy !== myUserId) {
          Vibration.vibrate(SOS_VIBRATION_PATTERN);
        }
      },
      // Qualquer evento de SOS invalida as queries de SOS. Alem disso guarda quem
      // reconheceu ("Pedro viu e esta indo") e esquece o que foi encerrado.
      SosUpdated: (payload) => {
        const p = payload as { id?: string; status?: string; byUserId?: string; byName?: string } | null;
        // Le o cache ANTES de invalidar: o evento tambem chega a sala da familia,
        // e so o reconhecimento do MEU alerta (que esta em ["sos","active"]) vai
        // para a tela de quem acionou.
        const mine = !!p?.id && !!qc.getQueryData<{ id: string }[]>(["sos", "active"])?.some((s) => s.id === p.id);
        invalidate([["sos"], ["family", "map"]]);
        if (!p?.id) return;
        if (p.status === "acknowledged") {
          if (mine) useSosAckStore.getState().record(p.id, p.byUserId ?? null, p.byName ?? null);
        } else if (p.status === "closed" || p.status === "expired") {
          useSosAckStore.getState().clear(p.id);
        }
      },
      // A member's own device is likely parked on /pending-approval or the
      // full tabs with a stale role — refetching /profile/me flips it live.
      MembershipApproved: () => invalidate([["profile", "me"], ["family"]]),
      MemberRoleChanged: () => invalidate([["profile", "me"], ["family"], ["zones"]]),
      ElderCheckedIn: () => invalidate([["elder", "check-in"], ["elder", "check-in-history"]]),
      ElderMedicationTaken: () => invalidate([["elder", "adherence"]]),
      // The caregiver changed the schedule: this is the elder's own phone.
      ElderMedicationsChanged: () => invalidate([["elder", "medications"], ["elder", "adherence"]]),
      ElderInactivityAlert: () => invalidate([["elder"]]),
      // "Sinal Alto": o aparelho tocado confirmou (tocou / silencio total / falhou /
      // a pessoa tocou em "Estou bem"). A tela do membro refaz o estado do toque.
      DeviceRingResult: () => invalidate([["ring"]]),
      // Someone pasted an invite code and is now awaiting this admin's approval
      // — refresh the family lists so the pending request shows up live.
      FamilyJoinRequested: () => invalidate([["family"]]),
      // Someone left or was taken out.
      FamilyMembersChanged: () => invalidate([["family"], ["parental"], ["elder"], ["zones"], ["family-consents"]]),
    };

    // Token lido na hora de cada (re)conexao, nunca o capturado por este efeito.
    const getToken = () => useSession.getState().session?.accessToken;
    // Token vencido (servidor derrubou o socket ou recusou o handshake): renova.
    // Se der certo, `token` muda e este efeito reabre o socket com o novo; se a
    // sessao for invalida, o refresh desloga; se for rede, o retorno ao
    // primeiro plano tenta de novo.
    const onAuthExpired = () => {
      void refreshSession();
    };
    // Reconexao com o app aberto (rede caiu e voltou): a consulta periodica estava
    // no ritmo lento, entao busca ja o que pode ter mudado nesse intervalo.
    const onReconnect = () => invalidate([["sos"], ["family", "map"], ["family"]]);
    connectRealtime(env.apiBaseUrl, getToken, handlers, onAuthExpired, onReconnect);

    // RECONEXAO AO VOLTAR DO SEGUNDO PLANO.
    //
    // Sem isto, todo evento em tempo real se perdia depois que o app ia para o
    // background: o Android suspende o thread de JS, o socket morre, e as deps
    // deste efeito ([status, token, qc]) nao mudam no retorno — entao ele nunca
    // reconectava. Encontrado em QA (2026-09-09): o responsavel aprovou a
    // entrada e a tela do novo membro ficou parada em "Conta em analise" para
    // sempre, apesar de o servidor ter emitido `MembershipApproved`
    // corretamente (validado por e2e-approval-realtime.mjs, 9/9).
    //
    // Ao voltar tambem invalidamos TUDO: o socket estava morto durante o
    // periodo em background, entao qualquer evento daquela janela foi perdido e
    // reconectar sozinho nao recupera o que passou.
    const sub = AppState.addEventListener("change", (estado) => {
      if (estado !== "active") return;
      if (!isRealtimeConnected()) {
        connectRealtime(env.apiBaseUrl, getToken, handlers, onAuthExpired, onReconnect);
      }
      qc.invalidateQueries();
    });

    return () => {
      sub.remove();
      disconnectRealtime();
    };
  }, [status, token, qc]);
}
