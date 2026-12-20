/**
 * "Sinal Alto" no aparelho TOCADO: interpretacao PURA do push de dados
 * `{ type: "ring-device", ringId, fromName, sentAt, expiresAt, durationSec }`
 * (apps/api/src/services/ringService.ts). Sem imports de RN para ter teste direto.
 */

export interface RingPayload {
  ringId: string;
  /** Como a familia chama quem esta tocando ("" = nao informado). */
  fromName: string;
  /** epoch ms de quando o servidor pediu o toque; 0 = desconhecido. */
  sentAt: number;
  /** epoch ms ate quando o pedido vale; 0 = desconhecido. */
  expiresAt: number;
  durationSec: number;
}

export const RING_DEFAULT_SEC = 30;
export const RING_MIN_SEC = 5;
export const RING_MAX_SEC = 60;
/** Sem `expiresAt` no payload, um push com mais de 2 min nao toca. */
const FALLBACK_VALID_MS = 2 * 60_000;

function num(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
}

/** O payload da tarefa tambem chega quando a pessoa TOCA/age numa notificacao
 *  (NotificationResponse, tem `actionIdentifier`). Isso nao e um pedido de toque. */
export function isNotificationResponse(raw: unknown): boolean {
  return !!raw && typeof raw === "object" && "actionIdentifier" in (raw as Record<string, unknown>);
}

/** Procura, em qualquer ponto do payload (o formato varia entre versoes do
 *  expo-notifications e plataformas, igual a extractType), o objeto de dados
 *  `type: "ring-device"`. */
export function parseRingPayload(raw: unknown): RingPayload | null {
  const seen = new Set<unknown>();
  const walk = (node: unknown, depth: number): Record<string, unknown> | null => {
    if (!node || typeof node !== "object" || depth > 5 || seen.has(node)) return null;
    seen.add(node);
    const obj = node as Record<string, unknown>;
    if (obj.type === "ring-device" && typeof obj.ringId === "string") return obj;
    for (const key of ["body", "dataString"]) {
      const v = obj[key];
      if (typeof v === "string" && v.startsWith("{")) {
        try {
          const found = walk(JSON.parse(v), depth + 1);
          if (found) return found;
        } catch {
          /* nao era JSON */
        }
      }
    }
    for (const v of Object.values(obj)) {
      const found = walk(v, depth + 1);
      if (found) return found;
    }
    return null;
  };
  const d = walk(raw, 0);
  if (!d) return null;
  const ringId = (d.ringId as string).trim();
  if (!ringId) return null;
  const dur = num(d.durationSec);
  return {
    ringId,
    fromName: typeof d.fromName === "string" ? d.fromName.trim().slice(0, 60) : "",
    sentAt: num(d.sentAt),
    expiresAt: num(d.expiresAt),
    durationSec: dur > 0 ? Math.min(RING_MAX_SEC, Math.max(RING_MIN_SEC, Math.round(dur))) : RING_DEFAULT_SEC,
  };
}

export type RingVerdict = "ring" | "expired" | "duplicate";

/** Toca, ignora por vencido (push atrasado pelo Doze) ou ignora por repetido
 *  (FCM reentrega / tarefa + listener de primeiro plano). */
export function ringVerdict(p: RingPayload, nowMs: number, alreadyHandled: ReadonlySet<string>): RingVerdict {
  if (alreadyHandled.has(p.ringId)) return "duplicate";
  const limit = p.expiresAt > 0 ? p.expiresAt : p.sentAt > 0 ? p.sentAt + FALLBACK_VALID_MS : 0;
  if (limit > 0 && nowMs > limit) return "expired";
  return "ring";
}

export type RingAckResult = "playing" | "silenced" | "failed" | "expired" | "dismissed";

/** Resultado nativo do som -> o que se confirma ao servidor. "busy" = o alarme do
 *  antifurto ja esta tocando: o aparelho esta, de fato, soando. */
export function ackForStart(native: string): RingAckResult {
  if (native === "playing" || native === "busy") return "playing";
  if (native === "silenced") return "silenced";
  return "failed";
}
