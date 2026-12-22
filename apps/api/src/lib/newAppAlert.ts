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
import type { PushKey, PushParam, PushParams } from "./pushMessages.js";

export interface NewAppAlert {
  /** Chave do catalogo de push (lib/pushMessages.ts): o texto sai no idioma de quem recebe. */
  key: PushKey;
  params: PushParams;
}

const MAX_NAMES = 3;

export function buildNewAppAlert(childName: string | PushParam, labels: string[]): NewAppAlert | null {
  const names = [...new Set(labels.map((l) => l.trim()).filter(Boolean))];
  if (names.length === 0) return null;
  if (names.length === 1) return { key: "newApp.one", params: { name: childName, apps: names[0] } };
  const apps = names.slice(0, MAX_NAMES).join(", ");
  const rest = names.length - MAX_NAMES;
  return {
    key: rest > 0 ? "newApp.manyMore" : "newApp.many",
    params: { name: childName, count: names.length, apps, rest },
  };
}
