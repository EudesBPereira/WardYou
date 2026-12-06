import { Linking, Platform } from "react-native";
import * as Location from "expo-location";
import * as Network from "expo-network";
import * as AppBlock from "@modules/app-block";
import { isTripTrackingRunning } from "@/services/location/tripLocationTracking";
import { isTripDeliveryStalled, readTripDelivery } from "@/services/location/tripDelivery";
import { storage } from "@/lib/storage";
import { getPushPermissionStatus } from "@/services/push/pushService";

/**
 * Diagnostico de protecao do aparelho.
 *
 * Existe porque o app tinha o habito de **afirmar uma protecao sem verificar se
 * ela esta disponivel**: o Modo Guarda aparecia ligado sem o sensor rodando, o
 * push dizia "ok" sem credencial, a tela de limites funcionava com a
 * acessibilidade desligada. Este modulo inverte isso — mede primeiro, e o que
 * nao estiver de pe vira um aviso com o caminho para resolver.
 *
 * O GPS e o caso mais importante e o que mais faltava: a permissao pode estar
 * concedida e a localizacao do aparelho **desligada no sistema**, e ai nada
 * funciona sem que nada avise.
 */

const OEM_BATTERY_ACK_KEY = "wardyou_oem_battery_ack";

export type NivelProtecao = "completa" | "limitada" | "acao" | "offline";

export type IdProblema =
  /** O usuario nunca ligou (ou desligou) a acessibilidade nos Ajustes. */
  | "accessibility"
  /** Ligada nos Ajustes, mas o servico NAO esta rodando - o caso do servico
   *  que crashou: o interruptor do Android continua "ligado" e nada bloqueia. */
  | "accessibilityDead"
  /** NAO FOI POSSIVEL VERIFICAR. Nao e uma afirmacao de que a protecao caiu.
   *  Existe para o app parar de gritar "desligada" quando o que houve foi uma
   *  medicao que nao deu para fazer - ver getAccessibilityStatus(). */
  | "accessibilityUnknown"
  /** Modo Guarda armado num aparelho adulto e acessibilidade desligada: o
   *  alarme toca mas a trava de tela (GLOBAL_ACTION_LOCK_SCREEN) nao acontece.
   *  Separado de "accessibility" porque o texto precisa falar do ANTIFURTO, e
   *  nao de limites de app -- quem arma o Modo Guarda pode nem ter criancas. */
  | "antifurtoLock"
  /** Modo Guarda armado sem "Alarmes e lembretes": o AppBlockAntifurtoService
   *  agenda o MESMO AppBlockWatchdog do escudo (onTaskRemoved), e sem alarme
   *  exato o Android 12+ recusa o FGS que ele dispara para ressuscitar o
   *  detector. Texto proprio: o `exactAlarm` fala da protecao da crianca. */
  | "antifurtoRestart"
  /** Modo Guarda armado no Android 14+ sem USE_FULL_SCREEN_INTENT (revogada
   *  por padrao em builds da Play): a tela trava e a sirene toca, mas o app
   *  nao acorda (AppBlockAntifurtoService.wakeAppForSos) e o SOS automatico
   *  NAO sai. */
  | "antifurtoSos"
  /** Modo Guarda armado num aparelho sem PIN/senha/padrao: lockNow() "trava"
   *  uma tela que destrava com um deslize -- a promessa do aparelho travado
   *  nao existe. */
  | "antifurtoInsecure"
  | "usageAccess"
  | "locationPermission"
  | "locationServices"
  /** MODO VIAGEM: permissao so "enquanto usa o app". A pessoa acha que esta
   *  compartilhando a viagem inteira; na verdade para quando ela fecha o app.
   *  O nivel ja era medido (nivelPermissaoLocalizacao devolve "whenInUse") e
   *  era JOGADO FORA -- so "denied" virava aviso. */
  | "locationBackground"
  /** MODO VIAGEM: a tarefa de rastreamento nao esta rodando. Mede o SO
   *  (isTripTrackingRunning), nao uma tentativa lembrada -- ensureTripLocation
   *  Tracking engole as proprias falhas. */
  | "tripTracking"
  /** MODO VIAGEM: a tarefa roda, mas NADA chega ao servidor ha tempo demais.
   *  Mede RESULTADO, nao pre-requisito -- o unico sinal que teria pego o caso
   *  medido em campo, onde permissao, GPS, servico e notificacao estavam todos
   *  "ok" e nenhuma posicao era entregue. Ver tripDelivery.ts. */
  | "tripDelivery"
  /** MODO VIAGEM em OEM agressiva (MIUI e afins): a restricao de bateria
   *  PROPRIA do fabricante -- separada da isencao padrao do Android -- pode
   *  sufocar o envio com o app fechado, e nao existe API para LER esse estado.
   *  So da para guiar, nao detectar. */
  | "oemBattery"
  | "battery"
  | "overlay"
  | "exactAlarm"
  | "deviceAdmin"
  | "push"
  | "network";

export interface Problema {
  id: IdProblema;
  /** `critica` derruba a funcao inteira; `degrada` deixa funcionar pior. */
  severidade: "critica" | "degrada";
  /** Abre a tela de sistema que resolve. Ausente quando nao ha para onde levar. */
  resolver?: () => void;
}

export interface Diagnostico {
  nivel: NivelProtecao;
  problemas: Problema[];
  /** Xiaomi/Huawei/Oppo/Vivo: matam servico em segundo plano por conta propria. */
  oemAgressiva: boolean;
}

export interface OpcoesDiagnostico {
  /** Cobra o que so existe no aparelho da crianca (acessibilidade, uso, etc). */
  modoCrianca?: boolean;
  /** Modo Guarda armado: a trava de tela do antifurto passa a exigir
   *  acessibilidade tambem num aparelho adulto. */
  antifurtoArmado?: boolean;
  /**
   * Cobra o que uma VIAGEM ATIVA precisa para o viajante ser acompanhado:
   * alem de permissao + GPS do sistema (que ja valiam para todo mundo), a
   * permissao de segundo plano e a tarefa de rastreamento de fato rodando.
   *
   * Passar `true` so quando existe viagem ativa: cobrar GPS de quem nao esta
   * viajando e o mesmo "gritar perigo onde nao ha" que esvazia o aviso.
   */
  emViagem?: boolean;
}

/** Ordem importa: e a ordem em que aparecem para o usuario resolver. */
export async function diagnosticar({
  modoCrianca = false,
  antifurtoArmado = false,
  emViagem = false,
}: OpcoesDiagnostico = {}): Promise<Diagnostico> {
  const problemas: Problema[] = [];
  const android = Platform.OS === "android";

  const online = await temRede();
  if (!online) {
    // Sem rede nao da para concluir mais nada com confianca — e o proprio
    // estado ja explica tudo que o usuario precisa saber agora.
    return { nivel: "offline", problemas: [{ id: "network", severidade: "critica" }], oemAgressiva: false };
  }

  // --- Localizacao: os dois lados. Permissao concedida com GPS desligado e o
  // caso silencioso que ninguem percebe.
  const [permissao, servicosLigados] = await Promise.all([
    nivelPermissaoLocalizacao(),
    servicosLocalizacaoLigados(),
  ]);
  if (permissao === "denied") {
    problemas.push({ id: "locationPermission", severidade: "critica", resolver: abrirAjustesDoApp });
  }
  if (!servicosLigados) {
    problemas.push({ id: "locationServices", severidade: "critica", resolver: abrirAjustesLocalizacao });
  }
  // Numa viagem ativa, "enquanto usa o app" NAO cumpre a promessa da funcao:
  // a regra do produto e "seus companheiros te acompanham ate a viagem
  // acabar", e isso exige segundo plano. `degrada`, nao `critica`: com o app
  // aberto o compartilhamento funciona de verdade -- o que quebra e o resto
  // do tempo, que e justamente quando a pessoa acha que esta tudo certo.
  if (emViagem && permissao === "whenInUse") {
    problemas.push({ id: "locationBackground", severidade: "degrada", resolver: abrirAjustesDoApp });
  }
  // A tarefa esta rodando MESMO? So faz sentido perguntar quando ha viagem
  // ativa e quando ha permissao para ela rodar -- sem permissao/GPS o aviso
  // certo ja esta acima, e repetir a mesma causa em duas linhas so dilui.
  if (emViagem) {
    // RESULTADO acima de pre-requisito: se ha rastreamento armado e nada e
    // entregue ha mais de 90s, isso e falha medida, nao deduzida -- e aparece
    // mesmo quando todos os pre-requisitos respondem "sim".
    if (isTripDeliveryStalled(await readTripDelivery())) {
      problemas.push({ id: "tripDelivery", severidade: "critica" });
    }
    // Guiar, nao detectar: o modo de bateria proprio da MIUI nao e legivel por
    // API nenhuma. Mostrado uma vez por instalacao ate a pessoa abrir a tela.
    if (android && AppBlock.isAggressiveOem() && !(await storage.getItem(OEM_BATTERY_ACK_KEY))) {
      problemas.push({
        id: "oemBattery",
        severidade: "degrada",
        resolver: () => {
          void storage.setItem(OEM_BATTERY_ACK_KEY, "1");
          AppBlock.openAppSettings();
        },
      });
    }
  }
  if (emViagem && permissao !== "denied" && servicosLigados) {
    const rodando = await rastreamentoDeViagemRodando();
    // `null` = nao deu para medir: nao afirma que caiu (mesmo criterio do
    // `accessibilityUnknown`). Only `false` -- medido e negativo -- vira aviso.
    if (rodando === false) {
      problemas.push({ id: "tripTracking", severidade: "critica" });
    }
  }

  if (android) {
    // --- Enforcement (so faz sentido cobrar no aparelho da crianca)
    if (modoCrianca) {
      // Tres estados, nao um booleano. "Nao consegui medir" vira um aviso
      // leve (`degrada`), nunca o alarme vermelho de protecao ausente: um
      // diagnostico que grita perigo onde nao ha ensina o usuario a ignorar o
      // aviso, e ai ele nao vale nada no dia em que o perigo for real.
      switch (AppBlock.getAccessibilityStatus()) {
        case "not_granted":
          problemas.push({ id: "accessibility", severidade: "critica", resolver: AppBlock.openAccessibilitySettings });
          break;
        case "granted_not_running":
          problemas.push({ id: "accessibilityDead", severidade: "critica", resolver: AppBlock.openAccessibilitySettings });
          break;
        case "unknown":
          problemas.push({ id: "accessibilityUnknown", severidade: "degrada" });
          break;
        case "running":
          break;
      }
      if (!AppBlock.hasUsageAccess()) {
        problemas.push({ id: "usageAccess", severidade: "critica", resolver: AppBlock.openUsageAccessSettings });
      }
      if (!AppBlock.isDeviceAdminActive()) {
        problemas.push({ id: "deviceAdmin", severidade: "degrada", resolver: AppBlock.requestDeviceAdmin });
      }
    }
    // --- Antifurto (Modo Guarda) num aparelho que NAO e de crianca.
    //
    // A trava de tela do antifurto usa a MESMA acessibilidade do enforcement
    // parental (AppBlockLock.lockNow -> GLOBAL_ACTION_LOCK_SCREEN). Ate
    // 13/09 a checagem de acessibilidade vivia inteira dentro de
    // `if (modoCrianca)`, o que era certo enquanto so o bloqueio parental
    // dependia dela. O antifurto criou a dependencia num aparelho adulto e o
    // diagnostico nao acompanhou: a home dizia "Protecao completa -- tudo que
    // a familia precisa esta ativo neste aparelho" com a acessibilidade
    // DESLIGADA, e o alarme disparava sem travar a tela. O fundador viu
    // exatamente isso em 13/09.
    //
    // `critica`: a sirene ainda toca, mas a promessa do Modo Guarda e que o
    // ladrao fique com um aparelho TRAVADO. Prometer isso na tela e nao
    // entregar e o defeito que este diagnostico existe para impedir.
    if (!modoCrianca && antifurtoArmado) {
      const statusA11y = AppBlock.getAccessibilityStatus();
      if (statusA11y === "not_granted" || statusA11y === "granted_not_running") {
        problemas.push({
          id: "antifurtoLock",
          severidade: "critica",
          resolver: AppBlock.openAccessibilitySettings,
        });
      }
    }
    if (antifurtoArmado) {
      // `critica`: sem senha de tela, "travar" e um deslize -- o mesmo
      // aparelho destravado na mao do ladrao que o `antifurtoLock` previne.
      if (!AppBlock.isDeviceSecure()) {
        problemas.push({ id: "antifurtoInsecure", severidade: "critica", resolver: abrirAjustesSeguranca });
      }
      // `degrada`: trava e sirene seguem funcionando (nada antes de
      // wakeAppForSos depende disso); o que se perde e o alerta a familia
      // quando o app esta fechado.
      if (!AppBlock.canUseFullScreenIntent()) {
        problemas.push({
          id: "antifurtoSos",
          severidade: "degrada",
          resolver: AppBlock.requestFullScreenIntentPermission,
        });
      }
      // Mesmo julgamento do `exactAlarm` da crianca, abaixo: em OEM que mata o
      // processo, "nao se recupera" e "nao protege". Um aviso so por aparelho:
      // no aparelho da crianca o `exactAlarm` ja cobre a mesma causa.
      if (!modoCrianca && !AppBlock.canScheduleExactAlarms()) {
        problemas.push({ id: "antifurtoRestart", severidade: "critica", resolver: AppBlock.requestScheduleExactAlarm });
      }
    }

    // --- Sobrevivencia em segundo plano (vale para qualquer perfil)
    if (!AppBlock.isIgnoringBatteryOptimizations()) {
      // Numa viagem ativa isto nao e degradacao, e a promessa central quebrada:
      // sem a isencao, o envio de posicao morre com o app fechado -- que e
      // exatamente quando a viagem depende dele. Medido em campo (2026-09-11):
      // o app NAO estava na whitelist (`dumpsys deviceidle`) apesar de
      // ensureBatteryOptimizationExemption() ser chamado -- ele pede uma vez e
      // nunca confere se foi concedido.
      problemas.push({
        id: "battery",
        // Com o Modo Guarda armado isto tambem e critico: o detector e um
        // foreground service que precisa sobreviver 24h -- sem a isencao, o
        // matador de tarefas da OEM derruba justamente quem deveria vigiar.
        severidade: emViagem || antifurtoArmado ? "critica" : "degrada",
        resolver: AppBlock.requestIgnoreBatteryOptimizations,
      });
    }
    // `critica`, not `degrada`: confirmed on-device (Redmi Note 10 / MIUI,
    // Android 12, 2026-09-11) that without this permission the blocked-app
    // panel is NOT a working degraded fallback — it's a non-interactive
    // "ghost" (the a11y-overlay path failed on this OEM, and the
    // full-screen-intent last resort renders without real touch focus), so
    // taps pass straight through to whatever is underneath (the launcher,
    // another app). The Home-kick still fires, but the child can tap through
    // the "blocked" screen to keep using the device. Verified live: granting
    // `SYSTEM_ALERT_WINDOW` via `adb shell appops set ... allow` turned the
    // exact same panel fully interactive (buttons started responding)
    // without any other change.
    if (modoCrianca && !AppBlock.canDrawOverlays()) {
      problemas.push({ id: "overlay", severidade: "critica", resolver: AppBlock.requestOverlayPermission });
    }
    // `critica`, not `degrada` (mesmo criterio de julgamento do `overlay` acima:
    // o que decide e o que acontece de fato no aparelho, nao a teoria). Sem
    // "Alarmes e lembretes" (Android 13+; auto-concedida antes disso — ver
    // `canScheduleExactAlarms`), o AppBlockWatchdog so tem o alarme inexato, e
    // Android 12+ recusa o `startForegroundService()` que ele dispara para
    // ressuscitar o escudo a partir de um BroadcastReceiver em segundo plano —
    // a tentativa e descartada em silencio pelo sistema (confirmado via
    // `dumpsys dropbox` no Redmi Note 10, 2026-09-11: `Background started FGS:
    // Disallowed ... code:DENIED`). Isso nao derruba a protecao enquanto o
    // processo esta de pe (por isso nao e como accessibility/usageAccess, que
    // faltam desde o primeiro instante) — mas nos aparelhos onde esse alarme
    // importa (o matador de tarefas agressivo da OEM matando o processo e
    // rotina, nao excecao), a recuperacao automatica e exatamente o unico
    // mecanismo que existe para trazer o escudo de volta sem a crianca reabrir
    // o app sozinha. "Nao se recupera" nesses aparelhos e, na pratica, "nao
    // protege" — a funcao inteira fica de fora ate alguem notar e reabrir.
    // So faz sentido cobrar no aparelho da crianca: o watchdog so existe para
    // ressuscitar o AppBlockShieldService/AccessibilityService de enforcement,
    // que so rodam em modoCrianca (ver AppBlockWatchdog.schedule chamado a
    // partir de AppBlockShieldService/AppBlockAccessibilityService/
    // AppBlockModule.setEnforcementState — nunca fora desse fluxo).
    if (modoCrianca && !AppBlock.canScheduleExactAlarms()) {
      problemas.push({ id: "exactAlarm", severidade: "critica", resolver: AppBlock.requestScheduleExactAlarm });
    }
  }

  // --- Push: sem isso SOS, alerta de zona e pedido de liberacao nao chegam.
  const push = await getPushPermissionStatus();
  if (push === "denied") {
    problemas.push({ id: "push", severidade: "critica", resolver: abrirAjustesDoApp });
  }

  return {
    nivel: calcularNivel(problemas),
    problemas,
    oemAgressiva: android ? AppBlock.isAggressiveOem() : false,
  };
}

function calcularNivel(problemas: Problema[]): NivelProtecao {
  if (problemas.some((p) => p.id === "network")) return "offline";
  if (problemas.some((p) => p.severidade === "critica")) return "acao";
  if (problemas.length > 0) return "limitada";
  return "completa";
}

async function temRede(): Promise<boolean> {
  try {
    const s = await Network.getNetworkStateAsync();
    return !!s.isConnected && s.isInternetReachable !== false;
  } catch {
    // Na duvida, assume online: um falso "offline" esconderia os outros avisos.
    return true;
  }
}

async function nivelPermissaoLocalizacao(): Promise<"always" | "whenInUse" | "denied"> {
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (!fg.granted) return "denied";
    if (Platform.OS !== "android") return "always";
    const bg = await Location.getBackgroundPermissionsAsync();
    return bg.granted ? "always" : "whenInUse";
  } catch {
    return "denied";
  }
}

/** A tarefa de rastreamento de viagem esta rodando? `null` = nao deu para
 *  medir — tratado como "nao afirmar nada", nunca como falha. */
async function rastreamentoDeViagemRodando(): Promise<boolean | null> {
  try {
    return await isTripTrackingRunning();
  } catch {
    return null;
  }
}

/** O GPS/localizacao do SISTEMA esta ligado? Independe de permissao do app. */
async function servicosLocalizacaoLigados(): Promise<boolean> {
  try {
    return await Location.hasServicesEnabledAsync();
  } catch {
    return true;
  }
}

function abrirAjustesLocalizacao(): void {
  if (Platform.OS === "android") {
    AppBlock.openLocationSettings();
    return;
  }
  abrirAjustesDoApp();
}

function abrirAjustesSeguranca(): void {
  Linking.sendIntent("android.settings.SECURITY_SETTINGS").catch(() => abrirAjustesDoApp());
}

function abrirAjustesDoApp(): void {
  if (Platform.OS === "android") {
    AppBlock.openAppSettings();
    return;
  }
  void import("expo-linking").then((L) => L.openSettings());
}
