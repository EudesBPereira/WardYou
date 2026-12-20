import { Platform } from "react-native";
import * as AppBlock from "@modules/app-block";
import i18n, { loadPersistedLanguage } from "@/i18n";
import { apiClient } from "@/services/api/client";
import { useSession } from "@/stores/session";
import {
  ackForStart,
  isNotificationResponse,
  parseRingPayload,
  ringVerdict,
  type RingAckResult,
} from "./ringPayload";

/**
 * "Sinal Alto" no aparelho TOCADO (Android). Chamado por:
 *  - a tarefa headless de push (`pushBackgroundTask.native.ts`) -- app em segundo
 *    plano OU fechado, o caso que importa;
 *  - o listener de primeiro plano (`usePushRegistration`), como rede de seguranca.
 * Os dois podem ver o MESMO push: `handled` deduplica por ringId.
 *
 * Ordem: o SOM primeiro (nativo, sincrono, sem esperar sessao nem rede), depois
 * o ack ao servidor. Cada etapa loga o RESULTADO (logcat `wardyou-ring`, via
 * nativeLog sincrono: console.* some na tarefa headless).
 */

const LOG_TAG = "wardyou-ring";
const handled = new Set<string>();

/** Rota aberta ao tocar a notificacao / pela tela cheia. */
export function ringDeepLink(ringId: string, fromName: string): string {
  return `wardyou://ring-alert?ringId=${encodeURIComponent(ringId)}&from=${encodeURIComponent(fromName)}`;
}

function texts(fromName: string) {
  return {
    title: fromName ? i18n.t("ringDevice.notifTitle", { name: fromName }) : i18n.t("ringDevice.notifTitleNoName"),
    body: i18n.t("ringDevice.notifBody"),
    stop: i18n.t("ringDevice.imOk"),
  };
}

export async function ackRing(ringId: string, result: RingAckResult): Promise<boolean> {
  // Sem sessao hidratada (tarefa headless com o processo recem-criado) o apiClient
  // nao tem token: hidrata do SecureStore, como as outras tarefas headless.
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      if (!useSession.getState().session) await useSession.getState().hydrate();
      await apiClient.post(`/api/v1/devices/ring/${encodeURIComponent(ringId)}/ack`, { result });
      AppBlock.nativeLog(LOG_TAG, `ack ${ringId} resultado=${result} ENVIADO (tentativa ${attempt})`);
      return true;
    } catch (e) {
      const status = (e as { status?: number })?.status;
      AppBlock.nativeLog(LOG_TAG, `ack ${ringId} resultado=${result} FALHOU status=${status ?? "rede"} (tentativa ${attempt})`);
      // 4xx (toque inexistente, sessao invalida) nao melhora tentando de novo.
      if (status && status >= 400 && status < 500 && status !== 429) return false;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  return false;
}

/** Devolve true se o payload era um pedido de toque (tratado ou ignorado). */
export async function handleRingPush(raw: unknown): Promise<boolean> {
  if (Platform.OS !== "android" || isNotificationResponse(raw)) return false;
  const p = parseRingPayload(raw);
  if (!p) return false;

  const verdict = ringVerdict(p, Date.now(), handled);
  if (verdict === "duplicate") {
    AppBlock.nativeLog(LOG_TAG, `push ${p.ringId} repetido -- ignorado`);
    return true;
  }
  handled.add(p.ringId);

  if (verdict === "expired") {
    // Push atrasado (Doze/sem rede): tocar minutos depois do toque no botao seria
    // errado. Nao toca e DIZ ao responsavel.
    AppBlock.nativeLog(LOG_TAG, `push ${p.ringId} VENCIDO (expiresAt=${p.expiresAt}) -- nao tocou`);
    await ackRing(p.ringId, "expired");
    return true;
  }

  const t = texts(p.fromName);
  const native = AppBlock.startRing(
    p.ringId,
    t.title,
    t.body,
    t.stop,
    ringDeepLink(p.ringId, p.fromName),
    p.durationSec * 1000,
  );
  const result = ackForStart(native);
  AppBlock.nativeLog(LOG_TAG, `toque ${p.ringId} resultado nativo=${native} -> ack=${result}`);

  // Idioma escolhido no app (pode diferir do do aparelho): so e lido depois do som
  // para o toque nao depender do storage. Se mudou, atualiza o texto da notificacao.
  if (native === "playing" || native === "silenced") {
    try {
      const before = i18n.language;
      await loadPersistedLanguage();
      if (i18n.language !== before) {
        const t2 = texts(p.fromName);
        AppBlock.startRing(p.ringId, t2.title, t2.body, t2.stop, ringDeepLink(p.ringId, p.fromName), p.durationSec * 1000);
      }
    } catch {
      /* texto no idioma do aparelho: aceitavel */
    }
  }

  await ackRing(p.ringId, result);
  return true;
}
