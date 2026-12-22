import { useMemo } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMocks } from "@/lib/env";
import { apiClient } from "@/services/api/client";
import { useMyFamilies } from "@/features/family/queries";
import { summarizeMemberPlatforms, type MemberPlatformInfo } from "./childPlatforms";

export interface DeviceDto {
  id: string;
  userId: string;
  deviceName: string;
  platform: string;
  isActive: boolean;
  sharePreciseLocation: boolean;
  isOnline: boolean;
  batteryLevel: number | null;
  latitude: number | null;
  longitude: number | null;
  lastSeenAt: string | null;
  locationCapturedAt: string | null;
}

export function useMyDevices() {
  return useQuery({
    queryKey: ["devices"],
    queryFn: () => (useMocks ? Promise.resolve<DeviceDto[]>([]) : apiClient.get<DeviceDto[]>("/api/v1/devices")),
  });
}

/** Linha de GET /api/v1/families/:familyId/devices (deviceService.getFamilyDevices).
 *  So os campos que o app usa; a posicao/bateria seguem a regra de consentimento. */
export interface FamilyDeviceDto {
  deviceId: string;
  userId: string;
  userName: string;
  deviceName: string;
  /** "Android" | "iOS" | ... (deviceService.normalizePlatform). */
  platform: string;
  isOnline: boolean;
}

/**
 * Plataforma dos aparelhos ATIVOS de cada membro das familias do usuario, por
 * `userId`. Usado pelo responsavel para avisar quando o celular de uma crianca
 * e um iPhone (sem bloqueio de apps nem limite de tempo ainda). Ver
 * childPlatforms.ts.
 *
 * Membro sem aparelho registrado nao aparece no mapa (o aparelho so nasce
 * depois do push): "nao sabemos" nunca vira "e Android" nem "e iPhone".
 */
export function useMemberPlatforms(): Map<string, MemberPlatformInfo> {
  const { data: families } = useMyFamilies();
  const results = useQueries({
    queries: (families ?? []).map((f) => ({
      queryKey: ["devices", "family", f.id],
      queryFn: () => apiClient.get<FamilyDeviceDto[]>(`/api/v1/families/${f.id}/devices`),
      staleTime: 60_000,
      enabled: !useMocks,
    })),
  });
  // `results` ganha identidade nova a cada render; a dependencia estavel e o dado.
  const dataKey = results.map((r) => r.dataUpdatedAt).join(",");
  return useMemo(
    () => summarizeMemberPlatforms(results.flatMap((r) => r.data ?? [])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dataKey],
  );
}

export function useCreateDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { deviceName: string; platform: string; sharePreciseLocation?: boolean }) =>
      apiClient.post<DeviceDto>("/api/v1/devices", input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["devices"] }),
  });
}

export function useUpdateDevice() {
  const qc = useQueryClient();
  return useMutation({
    meta: { tellFailure: true },
    mutationFn: ({ id, ...body }: { id: string; deviceName: string; sharePreciseLocation: boolean; isActive: boolean }) =>
      apiClient.put<DeviceDto>(`/api/v1/devices/${id}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["devices"] }),
  });
}

export function useDeleteDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiClient.del(`/api/v1/devices/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["devices"] }),
  });
}

/** Register a device's push token (PUT /devices/push-token). */
export function useRegisterPushToken() {
  return useMutation({
    mutationFn: (input: { deviceId: string; pushToken: string; pushLanguage?: string; timeZone?: string }) =>
      apiClient.put("/api/v1/devices/push-token", input),
  });
}
