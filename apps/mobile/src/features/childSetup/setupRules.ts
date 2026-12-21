/**
 * Regras PURAS do assistente de configuracao do celular da crianca (UX #5).
 *
 * A fonte da verdade do que falta continua sendo `diagnosticar()`: este modulo
 * so decide a ORDEM, o agrupamento (varios ids de problema -> um passo) e qual
 * passo mostrar agora. Nao conhece React nem modulo nativo, para ser testavel
 * no runner do Node.
 */

export type StepId =
  | "accessibility"
  | "usageAccess"
  | "overlay"
  | "deviceAdmin"
  | "battery"
  | "exactAlarm"
  | "hibernation"
  | "location"
  | "push"
  /** Autostart/recentes/pop-up de OEM agressiva: nao ha API para ler, so o
   *  "ja fiz" gravado pela tela protection-setup. */
  | "oemShield";

/**
 * Ordem: o que MAIS derruba a protecao primeiro.
 *  1. acessibilidade -- sem ela nada bloqueia;
 *  2. acesso de uso -- sem ele o tempo de tela nao conta e o limite nunca vence;
 *  3. sobreposicao -- sem ela a tela de "bloqueado" vira um fantasma que a
 *     crianca atravessa tocando (medido no Redmi, MIUI);
 *  4. administrador -- sem ele a crianca desinstala o app e tudo se vai;
 *  5. bateria, alarmes exatos e hibernacao -- sem eles o sistema mata a protecao
 *     e ela nao volta sozinha;
 *  6. localizacao e notificacao -- o responsavel deixa de ver/ser avisado, mas
 *     o bloqueio em si segue de pe;
 *  7. blindagem do fabricante, por ultimo (nao verificavel).
 */
export const STEP_ORDER: readonly StepId[] = [
  "accessibility",
  "usageAccess",
  "overlay",
  "deviceAdmin",
  "battery",
  "exactAlarm",
  "hibernation",
  "location",
  "push",
  "oemShield",
];

/** Que passo resolve cada problema do diagnostico. `null` = nao e um passo. */
export function stepForProblem(problemId: string): StepId | null {
  switch (problemId) {
    case "accessibility":
    case "accessibilityDead":
      // `accessibilityUnknown` fica de fora de proposito: "nao deu para medir"
      // nao e uma tarefa para o adulto.
      return "accessibility";
    case "usageAccess":
      return "usageAccess";
    case "overlay":
      return "overlay";
    case "deviceAdmin":
      return "deviceAdmin";
    case "battery":
      return "battery";
    case "exactAlarm":
      return "exactAlarm";
    case "hibernation":
      return "hibernation";
    case "locationPermission":
    case "locationServices":
    case "locationBackground":
      return "location";
    case "push":
    case "pushUndetermined":
      return "push";
    case "oemShield":
      return "oemShield";
    default:
      return null;
  }
}

/** Passos ainda pendentes, sem repeticao, na ordem de execucao. */
export function pendingSteps(problemIds: readonly string[]): StepId[] {
  const set = new Set<StepId>();
  for (const id of problemIds) {
    const step = stepForProblem(id);
    if (step) set.add(step);
  }
  return STEP_ORDER.filter((s) => set.has(s));
}

export interface WizardView {
  /** `step`: mostrar este passo. `review`: so restam passos pulados.
   *  `done`: nada pendente. */
  phase: "step" | "review" | "done";
  /** Passo em foco (fase `step`). */
  step: StepId | null;
  /** Passos pendentes que a pessoa pulou (fase `review`, ou resumo). */
  skippedPending: StepId[];
  /** "2 de 7": posicao do passo em foco dentro da lista fixada na abertura. */
  position: number;
  total: number;
}

/**
 * Qual tela mostrar agora.
 *
 * `order` e a lista FIXADA quando o assistente abriu (passos que estavam
 * pendentes naquele momento), para o "2 de 7" nao encolher conforme a pessoa
 * avanca. `pending` e a medicao de agora; `skipped` o que a pessoa pulou.
 *
 *  - o primeiro passo de `order` ainda pendente e nao pulado ganha o foco;
 *  - pulou tudo que restava: fase `review`, para voltar depois (nada some);
 *  - nada pendente: `done`.
 *
 * `manual` permite voltar a um passo anterior (botao Voltar): quando definido e
 * ainda pendente, ele vence.
 */
export function viewFor(
  order: readonly StepId[],
  pending: readonly StepId[],
  skipped: readonly StepId[],
  manual: StepId | null = null,
): WizardView {
  const pendingSet = new Set(pending);
  const skippedSet = new Set(skipped);
  const total = order.length;
  const stillPending = order.filter((s) => pendingSet.has(s));
  const skippedPending = stillPending.filter((s) => skippedSet.has(s));

  if (stillPending.length === 0) {
    return { phase: "done", step: null, skippedPending: [], position: total, total };
  }
  const focus =
    manual && pendingSet.has(manual) ? manual : stillPending.find((s) => !skippedSet.has(s)) ?? null;
  if (focus === null) {
    return { phase: "review", step: null, skippedPending, position: total, total };
  }
  return { phase: "step", step: focus, skippedPending, position: order.indexOf(focus) + 1, total };
}

/**
 * O passo para onde o botao Voltar leva: o pulado mais proximo ANTES do atual.
 * Passos ja resolvidos nao sao destino (nao ha o que refazer); `null` quando nao
 * ha nenhum pulado antes -- o botao some.
 */
export function previousSkipped(
  order: readonly StepId[],
  skippedPending: readonly StepId[],
  current: StepId | null,
): StepId | null {
  const limit = current === null ? order.length : order.indexOf(current);
  for (let i = limit - 1; i >= 0; i--) {
    if (skippedPending.includes(order[i])) return order[i];
  }
  return null;
}

/** Chave de "o assistente ja abriu sozinho neste aparelho para este usuario". O
 *  auto-abrir da home acontece UMA vez; depois, o caminho de volta e o botao do
 *  cartao de protecao. */
export function childSetupSeenKey(userId: string): string {
  return `wardyou_child_setup_seen_${userId}`;
}
