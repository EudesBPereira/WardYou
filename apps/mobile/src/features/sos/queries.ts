import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMocks } from "@/lib/env";
import { ApiError, apiClient } from "@/services/api/client";
import { SOS_ATTEMPT_TIMEOUT_MS, shouldRetrySos, sosRetryDelay } from "./sosRetry";
import { isRealtimeConnected } from "@/services/realtime/realtimeService";
import { LIVE_POLL, pollInterval } from "@/services/realtime/livePolling";
import type { SosEventDto, IncomingSosDto, TriggerSosRequest } from "@/services/api/types";

/** The user's currently active SOS events (for showing an "active" banner). */
export function useActiveSos() {
  return useQuery({
    queryKey: ["sos", "active"],
    enabled: !useMocks,
    queryFn: () => apiClient.get<SosEventDto[]>("/api/v1/sos/active"),
    // Quem aciona precisa ver "Pedro viu e esta indo" mesmo que o evento
    // realtime/push se perca (app em segundo plano, socket caido). Com o socket
    // de pe, o SosUpdated ja chega na hora: a consulta vira reserva.
    refetchInterval: () => pollInterval(LIVE_POLL.sosActive, isRealtimeConnected()),
  });
}

/** Trigger an SOS. Optionally attaches the current position and a family.
 *  Sem rede, insiste sozinho por ~30 min (ver `sosRetry.ts`). */
export function useTriggerSos() {
  const qc = useQueryClient();
  const startedAt = useRef(0);
  return useMutation({
    onMutate: () => {
      startedAt.current = Date.now();
    },
    mutationFn: (req: TriggerSosRequest) =>
      apiClient.post<SosEventDto>("/api/v1/sos", req, true, SOS_ATTEMPT_TIMEOUT_MS),
    retry: (failures, error) =>
      shouldRetrySos(
        failures,
        error instanceof ApiError ? (error.status < 500 ? "client" : "server") : "network",
        Date.now() - startedAt.current,
      ),
    retryDelay: sosRetryDelay,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sos"] });
    },
  });
}

/** Close an active SOS event. */
export function useCloseSos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sosId: string) => apiClient.put<SosEventDto>(`/api/v1/sos/${sosId}/close`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sos"] });
    },
  });
}

/**
 * SOS abertos DE OUTRAS PESSOAS das minhas famílias — o que o responsável
 * precisa para poder dizer "estou indo". Antes disto o único sinal de um
 * alerta na família era o push: dispensada a notificação, não havia mais
 * nenhuma superfície no app, e o endpoint de acknowledge ficava sem chamador.
 */
export function useIncomingSos() {
  return useQuery({
    queryKey: ["sos", "incoming"],
    enabled: !useMocks,
    queryFn: () => apiClient.get<IncomingSosDto[]>("/api/v1/sos/incoming"),
    // Um alerta de emergência não pode depender de o usuário puxar para
    // atualizar. O realtime também invalida esta chave (e o push avisa).
    refetchInterval: () => pollInterval(LIVE_POLL.sosIncoming, isRealtimeConnected()),
  });
}

/** "Estou indo": marca o alerta como visto e avisa quem acionou. */
export function useAcknowledgeSos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sosId: string) => apiClient.put<SosEventDto>(`/api/v1/sos/${sosId}/acknowledge`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sos"] });
    },
  });
}
