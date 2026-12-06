import type { Ionicons } from "@expo/vector-icons";
import type { ScreenKind } from "./disclosureRules";

/**
 * Forma de cada tela cheia. Os TEXTOS ficam nos locales (`disclosure.<kind>.*`),
 * nos 4 idiomas; aqui so a estrutura: quantas linhas de lista, quais blocos
 * existem e como os botoes se chamam. Mantido fora do componente para o
 * assistente da crianca e a tela usarem a mesma fonte.
 */
export interface ScreenShape {
  icon: keyof typeof Ionicons.glyphMap;
  /** Linhas `does1..doesN` (lista com marcador). `doesTitle` e o cabecalho. */
  bullets: number;
  /** Linhas `step1..stepN` (lista numerada) -- usado so pelo guia. */
  steps?: number;
  /** Bloco `not` (o que NAO faz / quem NAO ve), com cabecalho `notTitle`. */
  hasNot: boolean;
  /** Rodape `note`. */
  hasNote: boolean;
  /** Exemplo de notificacao (`exampleTitle`/`exampleBody`) -- priming de push. */
  hasExample?: boolean;
  /** `agree` = "Concordo e continuar" (divulgacao); `cta` = texto proprio. */
  primary: "agree" | "cta";
  /** Botao do meio, so no guia: abre os detalhes do app. */
  hasOpenAppDetails?: boolean;
}

export const SCREEN_SHAPE: Record<ScreenKind, ScreenShape> = {
  accessibility: { icon: "accessibility", bullets: 3, hasNot: true, hasNote: true, primary: "agree" },
  usageAccess: { icon: "stats-chart", bullets: 2, hasNot: true, hasNote: true, primary: "agree" },
  backgroundLocation: { icon: "location", bullets: 4, hasNot: true, hasNote: true, primary: "agree" },
  deviceAdmin: { icon: "lock-closed", bullets: 2, hasNot: true, hasNote: false, primary: "agree" },
  antifurtoDeviceAdmin: { icon: "lock-closed", bullets: 0, hasNot: true, hasNote: true, primary: "agree" },
  restrictedSettings: {
    icon: "construct",
    bullets: 0,
    steps: 4,
    hasNot: false,
    hasNote: true,
    primary: "cta",
    hasOpenAppDetails: true,
  },
  pushPriming: { icon: "notifications", bullets: 0, hasNot: false, hasNote: true, hasExample: true, primary: "cta" },
  locationPriming: { icon: "navigate", bullets: 0, hasNot: false, hasNote: true, primary: "cta" },
};
