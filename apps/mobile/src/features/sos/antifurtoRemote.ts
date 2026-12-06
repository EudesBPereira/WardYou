import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import * as AppBlock from "@modules/app-block";
import { env, hasApi, useMocks } from "@/lib/env";
import { storage } from "@/lib/storage";
import { apiClient } from "@/services/api/client";
import { useSession } from "@/stores/session";
import { useAntifurtoStore } from "@/stores/antifurto";

/**
 * Entrega ao servico NATIVO do antifurto o token restrito com que ele dispara
 * o SOS sozinho (POST /sos/antifurto/trigger), sem depender do app acordar.
 *
 * Por que: com o telefone arrancado em uso, o Android pode barrar o app de
 * subir depois do disparo, e ate 2026-12-06 o SOS so saia quando o JS montava
 * -- o alerta a familia nao saia justo no furto. O token so serve para isso
 * (audience propria, o guard normal da API recusa) e vence em 30 dias.
 */
const EXP_KEY = "wardyou_antifurto_remote_exp";
/** Renova quando faltar menos que isto: um aparelho armado e esquecido por
 *  semanas nao pode chegar ao furto com o token vencido. */
const RENEW_BEFORE_MS = 7 * 24 * 60 * 60_000;

let emAndamento: Promise<void> | null = null;

export function syncAntifurtoRemote(armed: boolean): Promise<void> {
  if (Platform.OS !== "android") return Promise.resolve();
  if (!armed) {
    AppBlock.clearAntifurtoRemote();
    void storage.removeItem(EXP_KEY);
    return Promise.resolve();
  }
  if (useMocks || !hasApi) return Promise.resolve();
  // Um so pedido por vez: hidratacao, arme e volta ao primeiro plano podem
  // chegar juntos.
  emAndamento ??= (async () => {
    try {
      const exp = Number((await storage.getItem(EXP_KEY)) ?? 0);
      if (AppBlock.hasAntifurtoRemote() && exp - Date.now() > RENEW_BEFORE_MS) return;
      const r = await apiClient.post<{ token: string; expiresAt: string }>("/api/v1/sos/antifurto/token", {});
      const expiresAtMs = Date.parse(r.expiresAt);
      if (!r.token || !Number.isFinite(expiresAtMs)) return;
      AppBlock.setAntifurtoRemote(env.apiBaseUrl.replace(/\/+$/, ""), r.token, expiresAtMs);
      await storage.setItem(EXP_KEY, String(expiresAtMs));
    } catch {
      // Best-effort: sem token o caminho JS (app acordando) continua valendo, e
      // a proxima volta ao primeiro plano tenta de novo.
    } finally {
      emAndamento = null;
    }
  })();
  return emAndamento;
}

/** Montado no AuthGate: sincroniza com sessao ativa e Modo Guarda hidratado, e
 *  de novo a cada volta ao primeiro plano (renovacao). */
export function useAntifurtoRemoteSync() {
  const authed = useSession((s) => s.status === "authenticated");
  const armed = useAntifurtoStore((s) => s.armed);
  const hydrated = useAntifurtoStore((s) => s.hydrated);

  useEffect(() => {
    if (!authed || !hydrated) return;
    void syncAntifurtoRemote(armed);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void syncAntifurtoRemote(useAntifurtoStore.getState().armed);
    });
    return () => sub.remove();
  }, [authed, armed, hydrated]);
}
