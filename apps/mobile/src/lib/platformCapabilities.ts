import { Platform } from "react-native";

/**
 * O que cada plataforma REALMENTE entrega -- ponto unico para esconder na UI
 * o que so existe no Android.
 *
 * Por que existe: o modulo nativo `app-block` e Android-only
 * (`expo-module.config.json` -> "platforms": ["android"]); no iOS o `index.ts`
 * devolve no-op/false/[] em tudo. Uma tela que oferece "bloquear apps" ou
 * "armar o Modo Guarda" num iPhone e uma promessa que o aparelho nao cumpre --
 * o mesmo defeito que o cartao de protecao (diagnostics.ts) existe para
 * impedir, e motivo de reprovacao na App Store (4.2 / 2.3). Ver
 * docs/store/apple-app-store-readiness.md, secoes 3 e 6.
 *
 * REGRA DE OURO desta tabela: cada flag e calculada para dar, no ANDROID,
 * exatamente o que a UI ja fazia antes (`true`). So o iOS muda. Por isso as
 * flags de "controle parental" sao `!ios` (web continua vendo a tela, como no
 * preview de desenvolvimento) e as nativas sao `android`.
 *
 * Constantes de modulo: `Platform.OS` nao muda em tempo de execucao, entao nao
 * ha o que reavaliar -- e telas/hooks podem consultar sem custo.
 */
const os = Platform.OS;
const isIos = os === "ios";
const isAndroid = os === "android";

export const capabilities = {
  /** Aparelho da CRIANCA aplicando regras: assistente de configuracao
   *  (/child-setup, /protection-setup), acessibilidade, acesso de uso,
   *  sobreposicao, Device Admin, orcamento de tempo e cartao "blindagem".
   *  No iOS isso seria a Screen Time API (FamilyControls) -- outro produto,
   *  ainda inexistente. */
  childDeviceEnforcement: !isIos,
  /** Telas do RESPONSAVEL que configuram o enforcement: limite diario, pausa
   *  remota, apps, horarios, uso por app, sites bloqueados. Servem a um aparelho
   *  Android de crianca; no iPhone do responsavel ficam escondidas na 1a versao
   *  iOS (escopo "Familia e Seguranca"). Trocar para `true` aqui as devolve. */
  guardianEnforcementControls: !isIos,
  /** Modo Guarda (antifurto): sensor em servico nativo, sirene no volume de
   *  alarme, trava de tela por Device Admin. Nada disso existe no iOS (sem
   *  servico em primeiro plano nem API de trava), e no web nao ha sensor. */
  antifurto: isAndroid,
  /** Itens do diagnostico de protecao que so existem no Android: acessibilidade,
   *  acesso de uso, sobreposicao, isencao de bateria, autostart, hibernacao,
   *  tela cheia, alarmes exatos, Device Admin. */
  androidProtectionDiagnostics: isAndroid,
} as const;
