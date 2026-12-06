/**
 * Checklist "Primeiros passos" do responsavel: criar a familia -> adicionar
 * quem vai ser protegido -> configurar o celular dessa pessoa. Some quando
 * concluido (ou quando o responsavel dispensa).
 *
 * Funcao pura: recebe o que a home ja carrega e diz o que falta.
 */
export type FirstStepKey = "createFamily" | "addMember" | "setupPhone";

export interface FirstStepsInput {
  hasFamily: boolean;
  /** Membros (ativos ou pendentes) que nao sao o proprio usuario. */
  otherMembersCount: number;
  /** Criancas da familia, como a lista do responsavel as ve. */
  children: { isConnected: boolean; hasAccessibility: boolean; hasUsageAccess: boolean }[];
}

export interface FirstStepsState {
  steps: { key: FirstStepKey; done: boolean }[];
  /** Primeiro passo pendente; null quando tudo concluido. */
  next: FirstStepKey | null;
  complete: boolean;
}

export function computeFirstSteps(input: FirstStepsInput): FirstStepsState {
  const createFamily = input.hasFamily;
  const addMember = input.hasFamily && input.otherMembersCount > 0;
  // "Celular configurado" = ao menos um aparelho de crianca conectado COM a
  // protecao ligada. So estar conectado nao basta: sem acessibilidade e zero
  // enforcement (ver parental/index.tsx).
  const setupPhone = input.children.some((c) => c.isConnected && c.hasAccessibility && c.hasUsageAccess);
  const steps: FirstStepsState["steps"] = [
    { key: "createFamily", done: createFamily },
    { key: "addMember", done: addMember },
    { key: "setupPhone", done: setupPhone },
  ];
  const next = steps.find((s) => !s.done)?.key ?? null;
  return { steps, next, complete: next === null };
}
