import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMocks } from "@/lib/env";
import { apiClient } from "@/services/api/client";

export interface PrivacySummaryDto {
  devices: number;
  locationEvents: number;
  userConsents: number;
  familyConsents: number;
  sosEvents: number;
  familyMemberships: number;
  auditLogs: number;
  tasks: number;
}

export interface AuditLogDto {
  id: string;
  actorUserId: string;
  targetUserId: string | null;
  action: string;
  sourceType: string;
  familyId: string | null;
  createdAt: string;
  metadata: unknown;
}

export interface AuditPage {
  items: AuditLogDto[];
  page: number;
  pageSize: number;
  total: number;
}

export function usePrivacySummary() {
  return useQuery({
    queryKey: ["privacy", "summary"],
    enabled: !useMocks,
    queryFn: () => apiClient.get<PrivacySummaryDto>("/api/v1/privacy/summary"),
  });
}

export function useMyActions() {
  return useQuery({
    queryKey: ["audit", "actions"],
    enabled: !useMocks,
    queryFn: () => apiClient.get<AuditPage>("/api/v1/audit/actions?pageSize=30"),
  });
}

export function useExportData() {
  return useMutation({ mutationFn: () => apiClient.post<unknown>("/api/v1/privacy/export", {}) });
}

export function useRevokeAllConsents() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiClient.post<{ revokedUserConsents: number; revokedFamilyConsents: number }>("/api/v1/privacy/revoke-all-consents", {}),
    // FIXED 2026-12-22: sem isto a tela de consentimentos seguia "concedido" e o
    // envio de posicao em segundo plano (que olha ["consents"]) seguia ligado
    // depois de "Revogar tudo" -- o servidor tinha revogado, o app nao sabia.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["consents"] });
      qc.invalidateQueries({ queryKey: ["family-consents"] });
      qc.invalidateQueries({ queryKey: ["family", "map"] });
      qc.invalidateQueries({ queryKey: ["privacy"] });
    },
  });
}

/**
 * Exclusao REAL da propria conta (K4): `DELETE /privacy/account`. Conta com
 * senha exige `password` (ausente -> 400 PASSWORD_REQUIRED, errada -> 403
 * INVALID_PASSWORD); conta so-Google aceita sem. 204 = apagada; quem chama
 * limpa a sessao e volta ao login.
 */
export function useDeleteMyAccount() {
  return useMutation({
    mutationFn: (password?: string) =>
      apiClient.del<void>("/api/v1/privacy/account", password ? { password } : {}),
  });
}

/** Responsavel exclui a conta de uma CRIANCA sua (K4): sem senha extra, o
 *  chamador pede biometria antes. Erros: 403/409 NOT_A_CHILD_ACCOUNT/CHILD_IN_OTHER_FAMILIES. */
export function useDeleteChildAccount() {
  return useMutation({
    mutationFn: (childUserId: string) => apiClient.del<void>(`/api/v1/privacy/account/${childUserId}`),
  });
}
