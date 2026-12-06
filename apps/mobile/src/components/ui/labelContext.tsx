import { createContext, useContext, type ReactNode } from "react";

/**
 * Rotulo acessivel herdado do ListItem pai.
 *
 * Um Toggle sozinho so diz "interruptor, ativado" ao leitor de tela -- sem
 * dizer DE QUE. Quase todo Toggle do app mora no `trailing` de um ListItem,
 * cujo titulo ja e o rotulo certo; o ListItem o publica aqui e o Toggle o usa
 * quando nao recebe um `accessibilityLabel` proprio.
 */
const AccessibleLabelContext = createContext<string | undefined>(undefined);

export function AccessibleLabelProvider({ label, children }: { label?: string; children: ReactNode }) {
  return <AccessibleLabelContext.Provider value={label}>{children}</AccessibleLabelContext.Provider>;
}

export function useInheritedAccessibleLabel(): string | undefined {
  return useContext(AccessibleLabelContext);
}
