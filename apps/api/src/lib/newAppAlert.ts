/**
 * Texto do aviso "a crianca instalou app novo" (pedido de mercado: todo
 * concorrente avisa; ver docs/launch/04-concorrencia.md 8.4).
 *
 * Funcao pura para teste. Regras:
 *  - O PRIMEIRO relatorio do aparelho traz todos os apps do celular: nao e
 *    "instalou agora" e nao gera aviso (quem decide e o chamador, ver
 *    reportInstalledApps).
 *  - Ate 3 nomes no corpo; acima disso, "e mais N". Nunca uma lista longa
 *    numa notificacao.
 *  - Nao afirma "ficou bloqueado": isso depende do modo de controle ativo
 *    no aparelho, que o servidor nao sabe neste ponto.
 */
export interface NewAppAlert {
  title: string;
  body: string;
}

const MAX_NAMES = 3;

export function buildNewAppAlert(childName: string, labels: string[]): NewAppAlert | null {
  const names = [...new Set(labels.map((l) => l.trim()).filter(Boolean))];
  if (names.length === 0) return null;
  if (names.length === 1) {
    return {
      title: `📲 ${childName} instalou um app`,
      body: `${names[0]}. Toque para ver e decidir se libera.`,
    };
  }
  const shown = names.slice(0, MAX_NAMES).join(", ");
  const rest = names.length - MAX_NAMES;
  return {
    title: `📲 ${childName} instalou ${names.length} apps`,
    body: `${shown}${rest > 0 ? ` e mais ${rest}` : ""}. Toque para ver e decidir se libera.`,
  };
}
