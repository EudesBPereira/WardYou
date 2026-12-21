import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMocks } from "@/lib/env";
import { apiClient } from "@/services/api/client";
import { useSession } from "@/stores/session";
import { CONSENT_TEXT_VERSION } from "@/lib/legal";

export type ConsentTypeName =
  | "LocationSharing"
  | "LiveLocation"
  | "DataAccess"
  | "Notifications"
  | "DeviceStatus"
  | "BatteryStatus"
  | "PreciseLocation"
  | "SosReceive"
  /** Dados de saude (remedios/adesao) -- so o PROPRIO idoso concede (K3, tipo 9). */
  | "HealthData";

// Only the consents that actually gate behaviour in the current backend are
// surfaced. LocationSharing gates map/device visibility AND the battery level
// (BatteryStatus was listed here as "battery on map" but never gated anything:
// the battery reached the family with it off -- removed 2026-12-06, the battery
// now follows the location gate in the API); SosReceive gates family emergency alerts.
// DataAccess was removed 2026-12-21: it read "allows processing your data", was off by
// default and changed nothing, so it recorded a "no" we did not honour. Processing
// rests on the Terms/Privacy acceptance (TermsAndPrivacy). The dead ones
// (PreciseLocation → device-level, LiveLocation/DeviceStatus/Notifications →
// not ported to the Node stack) are hidden to avoid redundant, no-op switches.
//
// DeviceStatus voltou em 2026-12-19: gateia o "Sinal Alto" (um responsavel toca o
// aparelho em volume alto, ver apps/api/src/services/ringService.ts). Adulto
// liga aqui; crianca recebe do responsavel (FamilyPermissions / "Tocar o celular").
export const CONSENT_TYPES: ConsentTypeName[] = [
  "LocationSharing",
  "SosReceive",
  "DeviceStatus",
];

/** Consentimentos que o IDOSO ve na tela dele (D6): localizacao propria + saude. */
export const ELDER_CONSENT_TYPES: ConsentTypeName[] = ["LocationSharing", "HealthData"];

export interface ConsentDto {
  id: string;
  type: ConsentTypeName;
  version: string;
  isActive: boolean;
  grantedAt: string;
  revokedAt: string | null;
}

/** Versao do texto aceito (gravada em `user_consents.Version`). */
const CONSENT_VERSION = CONSENT_TEXT_VERSION;

async function fetchConsents(): Promise<ConsentDto[]> {
  if (useMocks) return [];
  return apiClient.get<ConsentDto[]>("/api/v1/consents");
}

export function useConsents() {
  // Gated on auth, same pattern as useMyProfile/useTrips(enabled) — added
  // 2026-09-13 when usePresenceLocationBroadcast started calling this from
  // AuthGate (mounted unconditionally, incl. while on the (auth) screens);
  // without the gate this fired an authenticated GET with no token yet and
  // tripped the global ConnectionBanner on the login screen. Harmless no-op
  // for the two pre-existing callers (consents.tsx, FamilyPermissions), which
  // only ever render once already authenticated.
  const status = useSession((s) => s.status);
  return useQuery({ queryKey: ["consents"], queryFn: fetchConsents, enabled: status === "authenticated" });
}

export function useSetConsent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ type, active }: { type: ConsentTypeName; active: boolean }) =>
      active
        ? apiClient.post(`/api/v1/consents/${type}/accept`, { version: CONSENT_VERSION })
        : apiClient.post(`/api/v1/consents/${type}/revoke`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["consents"] });
      qc.invalidateQueries({ queryKey: ["family", "map"] });
    },
  });
}

// ── Family consents (so CRIANCA: o responsavel concede/revoga em nome dela) ──
// D4: para adulto (membro, responsavel, idoso) ninguem consente por ele -- a API
// responde 403 ADULT_OWN_CONSENT_REQUIRED. O adulto liga o proprio compartilhamento.
export interface FamilyConsentDto {
  id: string;
  type: ConsentTypeName;
  userId: string;
  isActive: boolean;
  grantedAt: string;
}

export function useFamilyConsents(familyId: string | undefined) {
  return useQuery({
    queryKey: ["family-consents", familyId],
    enabled: !!familyId && !useMocks,
    queryFn: () => apiClient.get<FamilyConsentDto[]>(`/api/v1/families/${familyId}/consents`),
  });
}

export function useGrantFamilyConsent(familyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, type }: { userId: string; type: ConsentTypeName }) =>
      apiClient.post(`/api/v1/families/${familyId}/members/${userId}/consent`, { type, version: CONSENT_VERSION }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["family-consents", familyId] });
      qc.invalidateQueries({ queryKey: ["family", "map"] });
    },
  });
}

/** Revoga um consentimento familiar (admin: qualquer um; guardian: so os que concedeu). */
export function useRevokeFamilyConsent(familyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, type }: { userId: string; type: ConsentTypeName }) =>
      apiClient.post(`/api/v1/families/${familyId}/members/${userId}/consent/${type}/revoke`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["family-consents", familyId] });
      qc.invalidateQueries({ queryKey: ["family", "map"] });
    },
  });
}
