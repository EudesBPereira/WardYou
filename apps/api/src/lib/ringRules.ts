/**
 * "Sinal Alto": o responsavel toca o aparelho de um membro da familia em volume
 * alto, mesmo no silencioso. Regras PURAS (sem Prisma) para terem teste direto:
 * quem pode tocar quem, e o limite que impede o recurso de virar assedio.
 *
 * O consentimento exigido e o "Status do dispositivo" (DeviceStatus) -- o texto
 * que o proprio app ja mostrava ("tocar ... seu aparelho remotamente"). A
 * leitura dele (crianca: proprio OU parental; adulto: SO o proprio) e do
 * consentService.canShareForRole; aqui entra so o resultado (`consent`).
 */
import { ROLE } from "../services/familyRoles.js";

/** 1 toque por alvo a cada 60 s, de QUEM for: dois responsaveis nao dobram o ritmo. */
export const RING_COOLDOWN_MS = 60_000;
/** Teto de rajada: no maximo N toques no mesmo alvo dentro da janela, mesmo respeitando o cooldown
 *  (so o cooldown permitiria 10 em 10 min; 5 e o que ainda cabe em "nao atende" sem virar assedio). */
export const RING_BURST_MAX = 5;
export const RING_BURST_WINDOW_MS = 10 * 60_000;
/** Quanto tempo o aparelho toca ate parar sozinho. */
export const RING_DURATION_SEC = 30;
/** Validade do comando: um push atrasado pelo Doze nao pode tocar minutos depois. */
export const RING_VALID_MS = 2 * 60_000;
/** Sem confirmacao do aparelho depois disto = "sem resposta" para o responsavel. */
export const RING_NO_RESPONSE_MS = 45_000;

/** remote_commands.CommandType: acima da faixa do enum legado (tabela sem uso no stack Node). */
export const REMOTE_COMMAND_RING = 100;
/** remote_commands.Status. */
export const RING_STATUS = { pending: 0, rang: 1, failed: 2 } as const;

/** O que o aparelho informa no ack. */
export const RING_ACK_RESULTS = ["playing", "silenced", "failed", "expired", "dismissed"] as const;
export type RingAckResult = (typeof RING_ACK_RESULTS)[number];

export type RingDenial =
  | "NOT_MEMBER" // quem pede nao e membro ativo da familia
  | "NOT_MANAGER" // so admin/responsavel toca
  | "SELF" // tocar o proprio aparelho nao e este recurso
  | "TARGET_NOT_MEMBER"
  | "CONSENT_REQUIRED"
  | "COOLDOWN"
  | "BURST_LIMIT";

export type RingDecision = { ok: true } | { ok: false; reason: RingDenial; retryAfterMs?: number };

export interface RingInput {
  /** Papel de quem pede NESTA familia (null = nao e membro ativo). */
  actorRole: number | null;
  /** Papel do alvo NESTA familia (null = nao e membro ativo). */
  targetRole: number | null;
  actorIsTarget: boolean;
  /** Resultado de canShareForRole(..., "DeviceStatus"). */
  consent: boolean;
  /** Instantes (ms epoch) dos toques anteriores ao alvo que contam (nao falhos). */
  recentRingsMs: number[];
  nowMs: number;
}

const MANAGERS = new Set<number>([ROLE.admin, ROLE.guardian]);

export function decideRing(p: RingInput): RingDecision {
  if (p.actorRole === null) return { ok: false, reason: "NOT_MEMBER" };
  if (!MANAGERS.has(p.actorRole)) return { ok: false, reason: "NOT_MANAGER" };
  if (p.actorIsTarget) return { ok: false, reason: "SELF" };
  if (p.targetRole === null) return { ok: false, reason: "TARGET_NOT_MEMBER" };
  // Consentimento ANTES do cooldown: sem ele nao ha toque nenhum, e a mensagem
  // certa e "peca/ative o consentimento", nao "espere 1 minuto".
  if (!p.consent) return { ok: false, reason: "CONSENT_REQUIRED" };

  const last = p.recentRingsMs.length > 0 ? Math.max(...p.recentRingsMs) : null;
  if (last !== null) {
    const wait = last + RING_COOLDOWN_MS - p.nowMs;
    if (wait > 0) return { ok: false, reason: "COOLDOWN", retryAfterMs: wait };
  }
  const inWindow = p.recentRingsMs.filter((t) => p.nowMs - t < RING_BURST_WINDOW_MS).sort((a, b) => a - b);
  if (inWindow.length >= RING_BURST_MAX) {
    // Libera quando o toque mais antigo que ainda conta sair da janela.
    const oldestCounting = inWindow[inWindow.length - RING_BURST_MAX];
    return { ok: false, reason: "BURST_LIMIT", retryAfterMs: oldestCounting + RING_BURST_WINDOW_MS - p.nowMs };
  }
  return { ok: true };
}

/** Segundos restantes de espera, arredondando PARA CIMA (nunca "0 s" com bloqueio ativo). */
export function retryAfterSeconds(retryAfterMs: number | undefined): number {
  return Math.max(1, Math.ceil((retryAfterMs ?? 0) / 1000));
}

export type RingViewStatus = "pending" | "rang" | "silenced" | "failed" | "expired" | "no_response";

/**
 * Estado que o responsavel ve, derivado da linha de remote_commands. Puro para
 * o "sem resposta" (pendente por tempo demais) ter teste direto.
 */
export function ringViewStatus(p: {
  status: number;
  result: string | null;
  createdAtMs: number;
  nowMs: number;
}): RingViewStatus {
  if (p.status === RING_STATUS.rang) return p.result === "silenced" ? "silenced" : "rang";
  if (p.status === RING_STATUS.failed) return p.result === "expired" ? "expired" : "failed";
  return p.nowMs - p.createdAtMs >= RING_NO_RESPONSE_MS ? "no_response" : "pending";
}

/** Resultado do ack -> Status da linha. `dismissed` nao muda o Status (so registra a hora). */
export function statusForAck(result: RingAckResult): number | null {
  if (result === "playing" || result === "silenced") return RING_STATUS.rang;
  if (result === "failed" || result === "expired") return RING_STATUS.failed;
  return null;
}
