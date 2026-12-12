import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, Platform } from "react-native";
import { useQueries } from "@tanstack/react-query";
import { useMocks } from "@/lib/env";
import { useSession } from "@/stores/session";
import { useConsents } from "@/features/consent/queries";
import { useMyFamilies } from "@/features/family/queries";
import { fetchZones } from "@/features/zones/queries";
import { getLocationPermissionLevel, type LocationPermissionLevel } from "@/services/location/locationService";
import { planGeofences, planSignature, shouldRegisterGeofences, type PlanZone } from "@/services/location/geofencePlan";
import { syncZoneGeofences } from "@/services/location/geofenceSync";
import { useGeofenceStore } from "./geofenceStore";

/** Reconsulta as zonas enquanto o app esta aberto: rede de seguranca do push silencioso "zones-sync". */
const ZONES_REFETCH_MS = 30 * 60_000;

/**
 * Mantem as cercas de zona do Geofencing API (Play Services) sincronizadas com as
 * zonas da familia, para o aviso de chegada/saida NAO depender do foreground
 * service de localizacao 24 h (a Play deixa de aceitar geofencing como uso de FGS
 * em 2027-01-27 -- docs/store/google-play-readiness.md, R1). Android; no-op fora.
 *
 * Mesmos portoes da presenca (`shouldRegisterGeofences`): sessao + autoconsentimento
 * LocationSharing + permissao "o tempo todo" medida (nunca pedida aqui). Diferente
 * dela, viagem ativa NAO pausa as cercas.
 *
 * So AGE quando tudo que decide ja foi medido: com consentimento/permissao/zonas
 * ainda carregando, desarmar seria tratar "nao sei" como "nao" e apagar as cercas
 * (e o token) a cada abertura do app. Desarma de verdade quando a sessao termina
 * ou quando o consentimento/permissao sao retirados.
 *
 * Re-roda quando o plano muda (zona criada/editada/apagada, via invalidacao local,
 * evento realtime `ZonesChanged` ou refetch), e a cada volta ao primeiro plano
 * (a permissao pode ter mudado nos Ajustes).
 */
export function useGeofenceSync() {
  const status = useSession((s) => s.status);
  const userId = useSession((s) => s.session?.userId);
  const platformOk = Platform.OS === "android" && !useMocks;
  const authenticated = platformOk && status === "authenticated";

  const { data: consents, isSuccess: consentsKnown } = useConsents();
  const consentActive = (consents ?? []).some((c) => c.type === "LocationSharing" && c.isActive);

  const { data: families, isSuccess: familiesKnown } = useMyFamilies();
  const zoneQueries = useQueries({
    queries: (families ?? []).map((f) => ({
      queryKey: ["zones", f.id],
      queryFn: () => fetchZones(f.id),
      refetchInterval: ZONES_REFETCH_MS,
    })),
  });
  // Uma familia cuja consulta falhou (ex.: convite ainda pendente) nao trava as outras.
  const zonesSettled = zoneQueries.every((q) => !q.isLoading);
  const zones = useMemo<PlanZone[]>(
    () => zoneQueries.flatMap((q) => q.data ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [zoneQueries.map((q) => q.dataUpdatedAt).join(",")],
  );

  const [permission, setPermission] = useState<LocationPermissionLevel | null>(null);
  const refreshPermission = useCallback(() => {
    getLocationPermissionLevel().then(setPermission).catch(() => {});
  }, []);
  useEffect(() => {
    if (!authenticated) return;
    refreshPermission();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") refreshPermission();
    });
    return () => sub.remove();
  }, [authenticated, refreshPermission]);

  const gateOpen = shouldRegisterGeofences({ enabled: authenticated, consentActive, permission });
  const known = consentsKnown && familiesKnown && zonesSettled && permission !== null;
  // Assinatura do plano: re-sincroniza so quando as cercas de fato mudam.
  const signature = planSignature(planGeofences(zones, userId));

  // Publica para o cartao de protecao quantas cercas este aparelho DEVERIA ter
  // (so com consentimento ativo: sem ele nao ha alerta a proteger). 0 = nao sei/nao ha.
  const plannedFences = planGeofences(zones, userId).length;
  const setFenceCount = useGeofenceStore((s) => s.setFenceCount);
  useEffect(() => {
    setFenceCount(authenticated && known && consentActive ? plannedFences : 0);
  }, [authenticated, known, consentActive, plannedFences, setFenceCount]);

  // Sessao encerrada: desarma (o token escopado some junto).
  useEffect(() => {
    if (!platformOk || status !== "unauthenticated") return;
    void syncZoneGeofences({ zones: [], userId: null, active: false });
  }, [platformOk, status]);

  useEffect(() => {
    if (!authenticated || !known) return;
    void syncZoneGeofences({ zones, userId, active: gateOpen });
    // `zones` entra pela assinatura (mesma identidade logica) para nao re-registrar a toa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated, known, gateOpen, signature, userId]);
}
