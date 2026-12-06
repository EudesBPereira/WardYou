/**
 * Estado da familia que o hero da home do responsavel exibe.
 *
 * O hero dizia "Todos seguros" sempre que ninguem estava em SOS -- inclusive sem
 * familia, com todos offline ou com a crianca sem protecao. O app nao SABE que
 * todos estao seguros; so sabe o que os aparelhos reportam. Entao o hero mostra
 * o PIOR estado real, nesta ordem:
 *
 *   1. SOS aberto de alguem da familia (com o nome)
 *   2. crianca com a protecao do aparelho desligada/incompleta
 *   3. crianca que ainda nao configurou o aparelho
 *   4. alguem sem sinal ha muito tempo
 *   5. sem familia / sem ninguem para acompanhar
 *   6. ninguem compartilhando localizacao
 *   7. tudo com sinal ("Todos com sinal"), sem prometer seguranca
 *
 * Funcao pura e testada: e a decisao que mais pesa na confianca do responsavel.
 */

/** Acima disto sem sinal, o hero deixa de ficar verde. 6h: um celular que
 *  dorme sem Wi-Fi nao acende, um que sumiu o dia inteiro acende. */
export const NO_SIGNAL_THRESHOLD_MS = 6 * 60 * 60_000;

export interface HomeIncomingSos {
  id: string;
  triggeredByName: string | null;
  triggeredAt: string;
  acknowledgedAt: string | null;
}

export interface HomeMember {
  userId: string | null;
  name: string;
  /** "online" | "offline" | "alert" vindo da API. */
  status: string;
  /** Ultimo sinal do aparelho (ISO) ou vazio/null. */
  lastSeenAt: string | null;
}

export interface HomeChild {
  userId: string;
  fullName: string;
  isConnected: boolean;
  lastSeenAt: string | null;
  hasUsageAccess: boolean;
  hasAccessibility: boolean;
}

export interface HomeStatusInput {
  hasFamily: boolean;
  myUserId: string | null;
  incomingSos: HomeIncomingSos[];
  /** Membros ATIVOS (inclui o proprio usuario; ele e ignorado aqui). */
  members: HomeMember[];
  children: HomeChild[];
  now?: Date;
}

export type HomeStatusKind =
  | "sos"
  | "childProtectionOff"
  | "childProtectionPartial"
  | "childNotSetUp"
  | "noSignal"
  | "noFamily"
  | "alone"
  | "nobodySharing"
  | "ok";

export type HomeStatusTone = "danger" | "warning" | "neutral" | "ok";

export interface HomeStatus {
  kind: HomeStatusKind;
  tone: HomeStatusTone;
  /** Nome de quem motiva o estado (SOS, crianca, quem sumiu). */
  name?: string;
  /** SOS: id do alerta; usado para levar ao card certo. */
  sosId?: string;
  /** SOS: quando foi acionado (ISO). */
  triggeredAt?: string;
  /** SOS: alguem ja confirmou que esta indo. */
  acknowledged?: boolean;
  /** Quantos outros membros compartilham sinal / total de outros membros. */
  sharing: number;
  total: number;
}

function msSince(iso: string | null | undefined, now: Date): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return now.getTime() - t;
}

export function computeHomeStatus(input: HomeStatusInput): HomeStatus {
  const now = input.now ?? new Date();
  const others = input.members.filter((m) => !input.myUserId || m.userId !== input.myUserId);
  const sharing = others.filter((m) => m.status !== "offline").length;
  const base = { sharing, total: others.length };

  // 1. SOS: o mais recente ainda sem ninguem a caminho tem prioridade; se todos
  //    ja tem alguem a caminho, mostra o mais recente mesmo assim (continua aberto).
  if (input.incomingSos.length > 0) {
    const byRecent = [...input.incomingSos].sort(
      (a, b) => new Date(b.triggeredAt).getTime() - new Date(a.triggeredAt).getTime(),
    );
    const pick = byRecent.find((s) => !s.acknowledgedAt) ?? byRecent[0];
    return {
      kind: "sos",
      tone: "danger",
      name: pick.triggeredByName ?? undefined,
      sosId: pick.id,
      triggeredAt: pick.triggeredAt,
      acknowledged: !!pick.acknowledgedAt,
      ...base,
    };
  }

  if (!input.hasFamily) return { kind: "noFamily", tone: "neutral", ...base };

  // 2. Crianca com protecao desligada (aparelho conectado, mas sem acessibilidade).
  const off = input.children.find((c) => c.isConnected && !c.hasAccessibility);
  if (off) return { kind: "childProtectionOff", tone: "warning", name: off.fullName, ...base };
  const partial = input.children.find((c) => c.isConnected && !c.hasUsageAccess);
  if (partial) return { kind: "childProtectionPartial", tone: "warning", name: partial.fullName, ...base };

  // 3. Crianca que nunca ligou o aparelho do app.
  const notSetUp = input.children.find((c) => !c.isConnected && !c.lastSeenAt);
  if (notSetUp) return { kind: "childNotSetUp", tone: "warning", name: notSetUp.fullName, ...base };

  // 4. Sem sinal ha muito tempo (crianca desconectada ou membro offline).
  const childGone = input.children.find((c) => {
    if (c.isConnected) return false;
    const age = msSince(c.lastSeenAt, now);
    return age !== null && age > NO_SIGNAL_THRESHOLD_MS;
  });
  if (childGone) return { kind: "noSignal", tone: "warning", name: childGone.fullName, ...base };
  const memberGone = others.find((m) => {
    if (m.status !== "offline") return false;
    const age = msSince(m.lastSeenAt, now);
    return age !== null && age > NO_SIGNAL_THRESHOLD_MS;
  });
  if (memberGone) return { kind: "noSignal", tone: "warning", name: memberGone.name, ...base };

  // 5. Familia criada, mas so com o proprio usuario.
  if (others.length === 0) return { kind: "alone", tone: "neutral", ...base };

  // 6. Todos offline (sem timestamp velho o bastante para acusar "sumiu").
  if (sharing === 0) return { kind: "nobodySharing", tone: "neutral", ...base };

  return { kind: "ok", tone: "ok", ...base };
}
