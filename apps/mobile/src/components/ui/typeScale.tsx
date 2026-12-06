import { createContext, useContext, type ReactNode } from "react";

/**
 * Escala tipografica do contexto. "elder" e o perfil idoso: corpo 20, titulos
 * 26-36 e NENHUM texto abaixo de 16 px (o caption do adulto tem 12).
 *
 * E um contexto, e nao uma prop de cada <Text>, para que uma tela inteira
 * (ElderHome, a lista "quem cuida de voce") troque de escala embrulhando-se
 * UMA vez e todo componente interno -- Badge, ListItem, Button -- herde sem
 * ser tocado. O sistema de fontes do Android (130-200%) continua se somando.
 */
export type TypeScale = "default" | "elder";

const TypeScaleContext = createContext<TypeScale>("default");

export function TypeScaleProvider({ scale, children }: { scale: TypeScale; children: ReactNode }) {
  return <TypeScaleContext.Provider value={scale}>{children}</TypeScaleContext.Provider>;
}

export function useTypeScale(): TypeScale {
  return useContext(TypeScaleContext);
}
