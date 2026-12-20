import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMocks } from "@/lib/env";
import { apiClient } from "@/services/api/client";

/** Estado do ultimo toque, como o servidor devolve (ringService.getLastRing). */
export type RingViewStatus = "pending" | "rang" | "silenced" | "failed" | "expired" | "no_response";

export interface LastRingDto {
  ringId: string | null;
  status: RingViewStatus | null;
  requestedAt?: string;
  requestedByMe?: boolean;
  completedAt?: string | null;
  /** A pessoa tocou em "Estou bem". */
  dismissedAt?: string | null;
  /** Espera restante do cooldown (0 = pode tocar). */
  retryAfterSeconds: number;
}

export interface RingRequestDto {
  ringId: string;
  status: "pending";
  devices: number;
  requestedAt: string;
}

/** Enquanto o toque esta pendente o estado e refeito a cada 2,5 s (o realtime
 *  `DeviceRingResult` costuma chegar antes; isto cobre o app sem socket). */
const PENDING_POLL_MS = 2500;

export function useLastRing(familyId: string | undefined, userId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["ring", familyId, userId],
    enabled: enabled && !!familyId && !!userId && !useMocks,
    queryFn: () => apiClient.get<LastRingDto>(`/api/v1/families/${familyId}/members/${userId}/ring/last`),
    refetchInterval: (q) => (q.state.data?.status === "pending" ? PENDING_POLL_MS : false),
  });
}

export function useRingMember(familyId: string, userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiClient.post<RingRequestDto>(`/api/v1/families/${familyId}/members/${userId}/ring`),
    // Mesmo no erro (429 cooldown): o estado do servidor decide o que a tela mostra.
    onSettled: () => qc.invalidateQueries({ queryKey: ["ring", familyId, userId] }),
  });
}
