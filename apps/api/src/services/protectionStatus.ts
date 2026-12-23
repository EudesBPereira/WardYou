/**
 * Logica PURA do status de protecao reportado pelo aparelho (K6) e do aviso de
 * silencio. Sem Prisma de proposito: e a parte que decide QUANDO avisar o
 * responsavel, e por isso tem teste direto.
 */

export type A11yState = "running" | "granted_not_running" | "not_granted" | "unknown";

export interface ProtectionStatus {
  a11y: A11yState;
  deviceAdmin: boolean;
  usageAccess: boolean;
}

export type ProtectionDownReason = "accessibility" | "accessibility_stopped" | "device_admin";

export const A11Y_STATES: readonly A11yState[] = ["running", "granted_not_running", "not_granted", "unknown"];

export function isA11yDown(a: A11yState): boolean {
  return a === "not_granted" || a === "granted_not_running";
}

/**
 * Junta o relato novo ao ultimo estado conhecido. `a11y: "unknown"` significa
 * "nao consegui medir" — NAO "desligado" — entao herda o anterior (mesma regra
 * do heartbeat: ausencia nao e queda).
 */
export function mergeProtection(prev: ProtectionStatus | null, next: ProtectionStatus): ProtectionStatus {
  if (next.a11y === "unknown" && prev) return { ...next, a11y: prev.a11y };
  return next;
}

/**
 * Quais quedas aconteceram entre `prev` e `merged`. Sem estado anterior nao ha
 * transicao (primeiro relato do aparelho nunca alerta). Cada queda so conta se
 * o estado anterior era "ligado" de forma CONHECIDA: `unknown` -> desligado nao
 * e transicao comprovada.
 */
export function detectProtectionDrops(prev: ProtectionStatus | null, merged: ProtectionStatus): ProtectionDownReason[] {
  if (!prev) return [];
  const drops: ProtectionDownReason[] = [];
  if (prev.a11y === "running" && isA11yDown(merged.a11y)) {
    drops.push(merged.a11y === "granted_not_running" ? "accessibility_stopped" : "accessibility");
  }
  if (prev.deviceAdmin && !merged.deviceAdmin) drops.push("device_admin");
  return drops;
}

/**
 * O que o relato de protecao que chega junto com a LOCALIZACAO grava na ficha
 * do aparelho da crianca (`child_device_statuses`), a mesma que o painel do
 * responsavel le para "conectado" e "acessibilidade ligada".
 *
 * Antes so o heartbeat (app ABERTO) atualizava a ficha. Com o app fechado, a
 * localizacao seguia chegando, mas o painel mostrava a crianca "desconectada
 * desde ontem" e a acessibilidade LIGADA enquanto ela estava parada (visto no
 * Redmi em 2026-12-23: o MIUI matou o servico e recusou religar).
 *
 * `unknown` nao toca em HasAccessibility: nao medido nao e desligado.
 */
export function deviceStatusPatch(p: ProtectionStatus, now: Date): {
  LastSeenAt: Date;
  HasUsageAccess: boolean;
  HasAccessibility?: boolean;
} {
  return {
    LastSeenAt: now,
    HasUsageAccess: p.usageAccess,
    ...(p.a11y === "unknown" ? {} : { HasAccessibility: p.a11y === "running" }),
  };
}

export function sameProtection(a: ProtectionStatus | null, b: ProtectionStatus): boolean {
  return !!a && a.a11y === b.a11y && a.deviceAdmin === b.deviceAdmin && a.usageAccess === b.usageAccess;
}

/** Le o estado de um MetadataJson gravado por `ProtectionStatusChanged`. */
export function parseStoredProtection(meta: unknown): ProtectionStatus | null {
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Record<string, unknown>;
  if (typeof m.a11y !== "string" || !A11Y_STATES.includes(m.a11y as A11yState)) return null;
  return { a11y: m.a11y as A11yState, deviceAdmin: m.deviceAdmin === true, usageAccess: m.usageAccess === true };
}

// ── Silencio do aparelho da crianca ─────────────────────────────────────────

export const SILENCE_AFTER_MS = 6 * 60 * 60_000;
/** Alem disto a crianca e tratada como conta abandonada: nao vale acordar ninguem. */
export const SILENCE_GIVE_UP_MS = 7 * 24 * 60 * 60_000;

/** Horario de silencio da familia (nao manda aviso de rotina de madrugada). */
export function isQuietHour(hhmm: string): boolean {
  const h = Number(hhmm.slice(0, 2));
  return h >= 22 || h < 7;
}

/** Esta crianca esta no intervalo em que um aviso de silencio e devido? */
export function isSilentNow(lastSeenAt: Date | null, now: Date): boolean {
  if (!lastSeenAt) return false;
  const age = now.getTime() - lastSeenAt.getTime();
  return age >= SILENCE_AFTER_MS && age < SILENCE_GIVE_UP_MS;
}
