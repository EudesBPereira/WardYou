import { create } from "zustand";
import { storage } from "@/lib/storage";

const KEY = "wardyou_app_lock_enabled";

interface AppLockState {
  /** The user turned the biometric app lock on (persisted). */
  enabled: boolean;
  /** Hydration finished (avoids a lock flash before we know the setting). */
  hydrated: boolean;
  /** Runtime: the app is currently locked and needs a biometric to proceed. */
  locked: boolean;
  /** The antifurto alarm screen is open. It has its own authentication, so the
   *  app lock must not prompt on top of it (it ate the 5 s cancel window and
   *  made the owner authenticate up to three times in a row). */
  alarmOpen: boolean;
  setAlarmOpen: (open: boolean) => void;
  /** The lock screen (light) is really on top of the app now. `locked` alone does
   *  not say it: it stays true where the gate is off (the child app). */
  covered: boolean;
  hydrate: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
  lock: () => void;
  unlock: () => void;
}

/**
 * WhatsApp-style biometric app lock. `enabled` is persisted; `locked` is
 * runtime state driven by AppLockGate (locks on cold start and whenever the
 * app returns from the background). The login screen is never locked — the
 * gate only arms while authenticated.
 *
 * LIGADO POR PADRAO desde 2026-09-09. Num app cujo proposito e proteger
 * crianca, o adversario mais provavel nao e um invasor remoto: e a propria
 * crianca com o telefone do responsavel na mao. Deixar isto opt-in, escondido
 * em Ajustes, significava que quase ninguem teria. Quem nao quiser, desliga —
 * e desligar pede autenticacao.
 *
 * Isto NAO substitui o `confirmSensitive` nas acoes destrutivas: o app lock so
 * re-tranca quando o app volta do background, entao nao cobre a janela em que o
 * responsavel esta com o app aberto e passa o telefone.
 */
// Native share sheets (`Share.share`, invite links, data export) put the app
// in the background exactly like switching away from it, so AppLockGate's
// background→foreground re-lock fires every time — turning every invite share
// into a fingerprint prompt (bug de campo #C). A share sheet isn't "leaving the
// app" the way a home-button press is: the user asked for it, it's system UI
// layered on top, and they're back in seconds. WhatsApp/Signal don't re-lock
// after their own share/camera intents either. `suppressNextRelock()` marks
// the *next* background→foreground cycle as expected so AppLockGate consumes
// it silently instead of locking; it auto-expires so a share sheet that never
// returns (or a genuine backgrounding right after) doesn't leave the app
// permanently unlockable.
const SUPPRESS_WINDOW_MS = 5 * 60_000;
let suppressUntil = 0;

/** Call right before opening a native share sheet / export flow.
 *  `windowMs` encurta a janela quando a ida e curta e previsivel (ex.: virar
 *  uma chave nos Ajustes) -- quanto menor, menos tempo um retorno "de graca"
 *  fica armado se a pessoa desistir no meio. */
export function suppressNextRelock(windowMs: number = SUPPRESS_WINDOW_MS): void {
  suppressUntil = Date.now() + windowMs;
}

/**
 * Roda um pedido de permissao do sistema sem re-trancar o app na volta.
 *
 * FIXED 2026-12-22 (emulador): a janela de permissao do Android e uma activity
 * propria; o app vai a "background" enquanto ela esta aberta e, ao responder
 * (mais de 2 s depois), o bloqueio pedia PIN. Visto no SOS: segurar o botao
 * pede a localizacao, a pessoa responde e da de cara com "Desbloquear WardYou"
 * em vez do estado do alerta e dos botoes de ligar para a emergencia. Quem pediu
 * a janela foi o proprio app, num gesto da pessoa -- nao e "sair do app".
 *
 * Depois que o pedido responde, sobra uma janela curta para absorver o
 * "active" que o RN entrega um pouco depois da promessa.
 */
export async function withoutRelock<T>(request: () => Promise<T>): Promise<T> {
  suppressNextRelock(2 * 60_000);
  try {
    return await request();
  } finally {
    suppressNextRelock(1_500);
  }
}

/** Consumes (clears) the suppression and reports whether it was active. */
export function consumeRelockSuppression(): boolean {
  const active = Date.now() < suppressUntil;
  suppressUntil = 0;
  return active;
}

export const useAppLock = create<AppLockState>((set) => ({
  enabled: true,
  hydrated: false,
  // Start locked so a cold start with the lock enabled prompts immediately,
  // before any authenticated screen is painted.
  locked: true,
  alarmOpen: false,
  covered: false,
  setAlarmOpen: (alarmOpen) => set({ alarmOpen }),

  hydrate: async () => {
    try {
      const raw = await storage.getItem(KEY);
      // Sem valor gravado = instalacao nova ou usuario que nunca mexeu:
      // vale o padrao ligado. So `"0"` explicito desliga.
      set({ enabled: raw !== "0", hydrated: true });
    } catch {
      set({ hydrated: true });
    }
  },

  setEnabled: async (enabled) => {
    await storage.setItem(KEY, enabled ? "1" : "0");
    // Enabling doesn't lock the current session (the user just authenticated to
    // turn it on); it takes effect on the next background→foreground / restart.
    set({ enabled, locked: false });
  },

  lock: () => set({ locked: true }),
  unlock: () => set({ locked: false }),
}));
