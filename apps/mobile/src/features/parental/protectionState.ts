/**
 * Estado da protecao de um aparelho de crianca, a partir do que o heartbeat
 * reporta. Sem React: usado pela lista de filhos e pela faixa do detalhe, e
 * testavel isolado.
 *
 * Ordem importa -- e a mesma da lista antiga (estadoProtecao): offline primeiro
 * (nao ha medida), depois a acessibilidade (sem ela e ZERO enforcement), depois
 * o acesso de uso (limites de tempo nao sao medidos).
 */
export type ProtectionKey = "on" | "partial" | "off" | "offline";
export type ProtectionTone = "safe" | "warning" | "danger";

export interface ProtectionInput {
  isConnected: boolean;
  hasAccessibility: boolean;
  hasUsageAccess: boolean;
}

export function protectionKey(c: ProtectionInput): ProtectionKey {
  if (!c.isConnected) return "offline";
  if (!c.hasAccessibility) return "off";
  if (!c.hasUsageAccess) return "partial";
  return "on";
}

export const PROTECTION_TONE: Record<ProtectionKey, ProtectionTone> = {
  on: "safe",
  partial: "warning",
  off: "danger",
  // Sem sinal nao e "tudo bem" nem alarme: nao sabemos. Ambar.
  offline: "warning",
};
