import { Platform } from "react-native";
import * as AppBlock from "@modules/app-block";
import { create } from "zustand";
import { storage } from "@/lib/storage";

const KEY = "wardyou_antifurto";

interface Persisted {
  armed: boolean;
  soundEnabled: boolean;
}

interface AntifurtoState extends Persisted {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setArmed: (armed: boolean) => Promise<void>;
  setSoundEnabled: (enabled: boolean) => Promise<void>;
}

async function persist(state: Persisted) {
  await storage.setItem(KEY, JSON.stringify(state));
}

/**
 * "Modo Guarda" (antifurto Fase 1 — see docs/antifurto.md): armed state e o
 * toggle da sirene, persistidos no SecureStore.
 *
 * O PIN proprio do app foi REMOVIDO em 2026-09-09. Ele era redundante:
 * `authenticateBiometric` usa `disableDeviceFallback: false`, entao o proprio SO
 * ja cai para o PIN/padrao do aparelho quando a digital falha. Manter um PIN do
 * app significava um segredo a mais, guardado em texto puro, mais fraco que o do
 * SO e que o usuario ainda tinha de lembrar. Chaves antigas com `pin` no JSON
 * persistido sao simplesmente ignoradas na hidratacao.
 */
/**
 * Espelha o estado do Modo Guarda nas prefs NATIVAS -- e o que liga e desliga
 * o AppBlockAntifurtoService, o detector que funciona com o app fechado.
 *
 * Mora aqui, e nao numa tela, porque ate 2026-09-13 este espelho vivia dentro
 * de app/(tabs)/sos.tsx: quem tinha o Modo Guarda armado e nao abrisse
 * justamente aquela aba ficava com o toggle dizendo LIGADO e nenhum detector
 * rodando. No store, toda mudanca de estado -- inclusive a carga inicial --
 * chega ao nativo por um caminho so.
 *
 * Ordem importa: o pref de som vai ANTES de armar, porque armar pode subir o
 * foreground service na mesma chamada, e uma leitura de acelerometro que caia
 * nesse instante deve ver o som ja correto, nao o default.
 */
function espelhaNoNativo(armed: boolean, soundEnabled: boolean) {
  if (Platform.OS !== "android") return;
  try {
    AppBlock.setAntifurtoSoundEnabled(soundEnabled);
    AppBlock.setAntifurtoArmed(armed);
  } catch {
    // APK anterior a esta versao nao tem as funcoes; o caminho JS antigo
    // continua valendo ate o proximo build.
  }
}

export const useAntifurtoStore = create<AntifurtoState>((set, get) => ({
  armed: false,
  soundEnabled: true,
  hydrated: false,

  hydrate: async () => {
    const raw = await storage.getItem(KEY);
    if (!raw) {
      set({ hydrated: true });
      return;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<Persisted>;
      const armed = parsed.armed ?? false;
      const soundEnabled = parsed.soundEnabled ?? true;
      set({ armed, soundEnabled, hydrated: true });
      espelhaNoNativo(armed, soundEnabled);
    } catch {
      set({ hydrated: true });
    }
  },

  setArmed: async (armed) => {
    const next = { armed, soundEnabled: get().soundEnabled };
    await persist(next);
    set({ armed });
    espelhaNoNativo(armed, next.soundEnabled);
  },

  setSoundEnabled: async (soundEnabled) => {
    const next = { armed: get().armed, soundEnabled };
    await persist(next);
    set({ soundEnabled });
    espelhaNoNativo(next.armed, soundEnabled);
  },
}));
