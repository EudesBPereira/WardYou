import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMocks } from "@/lib/env";
import { ApiError, apiClient } from "@/services/api/client";
import type { SosEventDto, IncomingSosDto, TriggerSosRequest } from "@/services/api/types";

/** The user's currently active SOS events (for showing an "active" banner). */
export function useActiveSos() {
  return useQuery({
    queryKey: ["sos", "active"],
    enabled: !useMocks,
    queryFn: () => apiClient.get<SosEventDto[]>("/api/v1/sos/active"),
    // Quem aciona precisa ver "Pedro viu e esta indo" mesmo que o evento
    // realtime/push se perca (app em segundo plano, socket caido).
    refetchInterval: 20_000,
  });
}

/** Trigger an SOS. Optionally attaches the current position and a family. */
export function useTriggerSos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: TriggerSosRequest) => apiClient.post<SosEventDto>("/api/v1/sos", req),
    // A weak signal deserves two more quick tries before telling someone in
    // danger that it did not go out. Safe to repeat: the server merges them.
    retry: (failures, error) => failures < 2 && !(error instanceof ApiError && error.status < 500),
    retryDelay: 1500,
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
    // atualizar. O realtime também invalida esta chave.
    refetchInterval: 30_000,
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
