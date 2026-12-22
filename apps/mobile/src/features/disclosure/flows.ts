import { withoutRelock } from "@/stores/appLock";
import { Platform } from "react-native";
import * as Location from "expo-location";
import * as AppBlock from "@modules/app-block";
import { storage } from "@/lib/storage";
import { askSystemThenSettings, dialogWasShown } from "@/lib/permissionAsk";
import { reportInstalledApps } from "@/features/parental/enforcement";
import { getPushPermissionStatus, registerForPush, usePushGrantNonce } from "@/services/push/pushService";
import { useLocationGrantNonce } from "@/services/location/locationService";
import { ensureDisclosure, showScreen } from "./disclosureStore";
import { mayHaveRestrictedSettings } from "./disclosureRules";

/**
 * Cada funcao aqui e UM pedido de permissao precedido da tela certa. E o ponto
 * unico que `diagnostics.ts`, o assistente da crianca, `protection-setup` e o
 * Modo Guarda chamam -- ninguem mais abre a tela de sistema por conta propria.
 *
 * Contrato comum: se a pessoa responder "Agora não", NADA do sistema e aberto e
 * a funcao resolve sem erro. Recusar nao quebra o app.
 */

const PRIMING_DISMISSED_PREFIX = "wardyou_priming_dismissed_";

/** A pessoa ja disse "Agora não" a este priming? (impede o pedido AUTOMATICO de
 *  voltar a cada abertura; o cartao de protecao continua oferecendo.) */
export async function wasPrimingDismissed(kind: "pushPriming" | "locationPriming"): Promise<boolean> {
  try {
    return (await storage.getItem(PRIMING_DISMISSED_PREFIX + kind)) === "1";
  } catch {
    return false;
  }
}

async function markPrimingDismissed(kind: "pushPriming" | "locationPriming"): Promise<void> {
  try {
    await storage.setItem(PRIMING_DISMISSED_PREFIX + kind, "1");
  } catch {
    /* best-effort */
  }
}

/**
 * Acessibilidade (controle parental).
 *
 * Ordem: divulgacao -> [guia de "Configuracao restrita" no Android 13+] ->
 * Ajustes de acessibilidade.
 *
 * O guia so entra quando o servico NAO foi concedido ainda (`restricted: true`);
 * no caso "ligado mas parado" (`accessibilityDead`) a pessoa so precisa desligar
 * e ligar, e o guia seria ruido. Ele nao afirma que o bloqueio existe -- ensina
 * o caminho "se a opcao aparecer cinza" (nao ha API que diga se e o caso).
 */
export async function requestAccessibility({ restricted = true }: { restricted?: boolean } = {}): Promise<void> {
  if (!(await ensureDisclosure("accessibility"))) return;
  if (restricted && mayHaveRestrictedSettings(Platform.OS, Platform.Version)) {
    if (!(await showScreen("restrictedSettings"))) return;
  }
  AppBlock.openAccessibilitySettings();
}

/** Acesso de uso (+ lista de apps instalados, que o mesmo texto cobre). */
export async function requestUsageAccess(): Promise<void> {
  if (!(await ensureDisclosure("usageAccess"))) return;
  // Com o aceite gravado a lista de apps ja pode seguir (antes ficava retida em
  // reportInstalledApps); sem isto o responsavel so a veria na proxima abertura.
  void reportInstalledApps();
  // Aparelho que ja tinha o acesso ligado antes da divulgacao existir: o aceite
  // acabou de ser gravado, nao ha nada a abrir nos Ajustes.
  if (AppBlock.hasUsageAccess()) return;
  AppBlock.openUsageAccessSettings();
}

/** Device Admin no aparelho da CRIANCA (impedir desinstalacao). */
export async function requestParentalDeviceAdmin(): Promise<void> {
  if (!(await ensureDisclosure("deviceAdmin"))) return;
  AppBlock.requestDeviceAdmin();
}

/**
 * Trava de tela do Modo Guarda (antifurto) num aparelho ADULTO. Texto proprio,
 * separado do parental: quem arma o Modo Guarda pode nem ter criancas.
 *
 * D10: o mecanismo e o Device Admin, nao a acessibilidade. E este o ponto unico
 * a trocar se o mecanismo nativo mudar.
 */
export async function requestAntifurtoLock(): Promise<void> {
  if (!(await ensureDisclosure("antifurtoDeviceAdmin"))) return;
  // Variante com a explicacao do Modo Guarda no dialogo do sistema (nao a de
  // "protecao contra desinstalacao" do responsavel).
  AppBlock.requestDeviceAdminForAntifurto();
}

/**
 * Notificacoes, com priming. O pedido do sistema so sai depois de "Ativar".
 * Devolve `true` se ficou concedido.
 */
export async function requestPushWithPriming(): Promise<boolean> {
  const status = await getPushPermissionStatus();
  if (status === "granted") return true;
  if (status === "unsupported") return false;

  // Sem atalho por `canAskAgain` direto aos Ajustes: no Android ele mente
  // depois de um dialogo fechado sem resposta (ver lib/permissionAsk). O
  // pedido e sempre tentado; se o sistema nao mostrar nada, ai sim, Ajustes.
  if (!(await showScreen("pushPriming"))) {
    await markPrimingDismissed("pushPriming");
    return false;
  }
  const t0 = Date.now();
  const token = await registerForPush({ prompt: true });
  if (token === null && !dialogWasShown(Date.now() - t0) && (await getPushPermissionStatus()) !== "granted") {
    AppBlock.openAppSettings();
  }
  // Mesmo recusado o contador sobe: o registro automatico re-mede e o cartao
  // de protecao reflete o resultado.
  usePushGrantNonce.getState().bump();
  return token !== null;
}

/**
 * Localizacao "enquanto usa o app", com priming. A de segundo plano NAO passa
 * por aqui: ela tem divulgacao propria dentro de `requestLocationAlways`.
 */
export async function requestLocationWithPriming(): Promise<boolean> {
  if (Platform.OS === "web") return true;
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (fg.status === "granted") return true;
    // NAO usar fg.canAskAgain para pular direto aos Ajustes: no Android ele
    // mente depois de um dialogo fechado sem resposta (ver lib/permissionAsk).
    if (!(await showScreen("locationPriming"))) {
      await markPrimingDismissed("locationPriming");
      return false;
    }
    const res = await askSystemThenSettings(
      () => withoutRelock(() => Location.requestForegroundPermissionsAsync()),
      () => AppBlock.openAppSettings(),
    );
    return res.status === "granted";
  } catch {
    return false;
  } finally {
    useLocationGrantNonce.getState().bump();
  }
}
