import { create } from "zustand";

/**
 * Quantas cercas de zona ESTE aparelho deveria ter registradas (alertas de zona
 * pela Geofencing API). Escrito por useGeofenceSync, lido pelo cartao de protecao
 * da home -- o diagnostico precisa saber que ha um recurso dependente de
 * "localizacao o tempo todo" para poder avisar quando a permissao nao basta
 * (CLAUDE.md: recurso que depende de permissao TEM que se declarar na home).
 *
 * 0 enquanto o consentimento/zonas ainda nao foram medidos: "nao sei" nunca vira alarme.
 */
interface GeofenceState {
  fenceCount: number;
  setFenceCount: (n: number) => void;
}

export const useGeofenceStore = create<GeofenceState>((set) => ({
  fenceCount: 0,
  setFenceCount: (fenceCount) => set((s) => (s.fenceCount === fenceCount ? s : { fenceCount })),
}));
