// Web / iOS stub: a Geofencing API do Play Services e so Android. A implementacao
// real vive em geofenceSync.native.ts (resolvido em iOS/Android; no iOS o modulo
// nativo "app-block" e o stub e devolve "unsupported", entao nada e registrado).
import type { PlanZone } from "./geofencePlan";

export interface SyncInput {
  zones: PlanZone[];
  userId: string | null | undefined;
  active: boolean;
}

export async function syncZoneGeofences(_input: SyncInput): Promise<string> {
  return "unsupported";
}

export async function refreshGeofencesFromServer(_userId: string): Promise<void> {
  /* no-op fora do Android */
}
