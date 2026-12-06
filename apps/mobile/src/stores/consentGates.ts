import { create } from "zustand";
import { storage } from "@/lib/storage";

const KEY = "wardyou_consent_gates";

/** Marcas locais (por usuario) de telas de consentimento/aviso ja vistas.
 *  So UX: o que vale juridicamente e gravado na API (consentimentos); aqui
 *  guardamos apenas "esta pessoa ja foi apresentada a esta tela", para nao
 *  reabri-la a cada partida a frio -- inclusive quando ela RECUSOU. */
export interface ConsentGateFlags {
  /** Declarou ser menor de 18 no cadastro (resposta `isMinor`). */
  minor?: boolean;
  /** O idoso ja decidiu (aceitou ou recusou) a tela de consentimento proprio (D6). */
  elderDecided?: boolean;
  /** A crianca ja viu o aviso "O WardYou esta ligado neste celular" (E8). */
  childNoticeSeen?: boolean;
}

interface State {
  byUser: Record<string, ConsentGateFlags>;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  patch: (userId: string, flags: ConsentGateFlags) => Promise<void>;
}

export const useConsentGates = create<State>((set, get) => ({
  byUser: {},
  hydrated: false,

  hydrate: async () => {
    if (get().hydrated) return;
    let byUser: Record<string, ConsentGateFlags> = {};
    try {
      const raw = await storage.getItem(KEY);
      if (raw) byUser = JSON.parse(raw) as Record<string, ConsentGateFlags>;
    } catch {
      byUser = {};
    }
    // Mescla com o que ja foi gravado em memoria antes da hidratacao terminar.
    set({ byUser: { ...byUser, ...get().byUser }, hydrated: true });
  },

  patch: async (userId, flags) => {
    await get().hydrate(); // nunca sobrescreve o que ja estava no disco
    const cur = get().byUser;
    const next = { ...cur, [userId]: { ...cur[userId], ...flags } };
    set({ byUser: next });
    try {
      await storage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* best-effort: so UX */
    }
  },
}));
