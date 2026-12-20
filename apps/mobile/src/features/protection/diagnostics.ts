import { Linking, Platform } from "react-native";
import * as Location from "expo-location";
import * as Network from "expo-network";
import * as AppBlock from "@modules/app-block";
import { isTripTrackingRunning } from "@/services/location/tripLocationTracking";
import { isTripDeliveryStalled, readTripDelivery } from "@/services/location/tripDelivery";
import { storage } from "@/lib/storage";
import { capabilities } from "@/lib/platformCapabilities";
import { getPushPermissionStatus } from "@/services/push/pushService";
import { requestLocationAlways } from "@/services/location/locationService";
import {
  requestAccessibility,
  requestAntifurtoLock,
  requestLocationWithPriming,
  requestParentalDeviceAdmin,
  requestPushWithPriming,
  requestUsageAccess,
} from "@/features/disclosure/flows";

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
  /** Modo Guarda armado num aparelho adulto sem o Device Admin ativo: o
   *  alarme toca mas a trava de tela (DevicePolicyManager.lockNow) nao acontece.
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
  | "antifurtoScreen"
  /** "SINAL ALTO": este aparelho pode ser tocado por um responsavel, mas o Android
   *  14+ nao deixa a notificacao do toque subir em tela cheia por cima do bloqueio.
   *  O som toca, a notificacao aparece e o botao "Estou bem" funciona mesmo assim --
   *  o que se perde e a tela grande com quem esta chamando. Texto proprio: quem
   *  aceita o toque pode nem usar o Modo Guarda. */
  | "ringScreen"
  | "antifurtoLocation"
  /** ALERTAS DE ZONA (Geofencing API): ha zona valendo para este aparelho, mas a
   *  localizacao so vale "enquanto usa o app" -- o sistema so entrega a
   *  transicao de cerca com o app fechado se for "o tempo todo". Vale para
   *  QUALQUER perfil (adulto, crianca, idoso), por isso nao fica atras de
   *  modoCrianca. */
  | "zonesBackground"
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
  /** "Pausar atividade do app se nao for usado" ligado (Android 11+). Meses sem
   *  ABRIR o app = permissoes revogadas e app parado, e app parado nao recebe
   *  FCM: o SOS da familia deixa de chegar sem nenhum aviso. Vale para todo
   *  perfil -- o responsavel que so abre o app quando algo acontece e o caso
   *  tipico. `degrada`: hoje funciona; o risco e o futuro silencioso. */
  | "hibernation"
  /** Autostart da Xiaomi desligado (lido da AppOp 10008): apos atualizar ou
   *  reiniciar, o sistema nao deixa o app voltar sozinho. */
  | "autostart"
  | "overlay"
  | "exactAlarm"
  | "deviceAdmin"
  | "push"
  /** Notificacao ainda NAO pedida (Android 13+/iOS): nem concedida nem negada.
   *  Existe porque o pedido a frio saiu do primeiro render -- sem este caso, quem
   *  responde "Agora não" ao priming ficaria com o cartao "Protecao completa"
   *  e SEM receber SOS. */
  | "pushUndetermined"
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
  /** Ha cerca de zona planejada para este aparelho (useGeofenceStore). So entao o
   *  alerta de zona passa a depender da permissao de segundo plano. */
  zonasAtivas?: boolean;
  /** Este aparelho pode ser tocado por um responsavel ("Sinal Alto"): e o aparelho
   *  de uma crianca (`modoCrianca`) OU o titular ligou o consentimento "Status do
   *  dispositivo". Vale para adulto tambem -- nao fica atras de `modoCrianca`. */
  aceitaToque?: boolean;
}

/** Ordem importa: e a ordem em que aparecem para o usuario resolver. */
export async function diagnosticar({
  modoCrianca = false,
  antifurtoArmado = false,
  emViagem = false,
  zonasAtivas = false,
  aceitaToque = false,
}: OpcoesDiagnostico = {}): Promise<Diagnostico> {
  const problemas: Problema[] = [];
  // Itens de protecao exclusivos do Android (acessibilidade, uso, sobreposicao,
  // bateria, autostart, hibernacao, tela cheia, alarmes exatos, Device Admin):
  // no iPhone nao existem e NAO podem aparecer no cartao. Mesmo valor de
  // `Platform.OS === "android"` -- ver lib/platformCapabilities.ts.
  const android = capabilities.androidProtectionDiagnostics;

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
    // Priming + pedido do sistema quando o Android ainda deixa; Ajustes quando a
    // negativa e permanente (requestLocationWithPriming decide).
    problemas.push({
      id: "locationPermission",
      severidade: "critica",
      resolver: () => void requestLocationWithPriming(),
    });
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
    problemas.push({ id: "locationBackground", severidade: "degrada", resolver: pedirLocalizacaoSempre });
  }
  // CELULAR DA CRIANCA: a posicao dela com o app fechado e o que o responsavel
  // espera ver no mapa (D11: a crianca nao desliga a propria localizacao). Com
  // "so enquanto usa", o ponto some assim que ela sai do app. `degrada`: com o
  // app aberto funciona; e o resto do dia que fica cego.
  if (!emViagem && modoCrianca && permissao === "whenInUse") {
    problemas.push({ id: "locationBackground", severidade: "degrada", resolver: pedirLocalizacaoSempre });
  }
  // MODO GUARDA no aparelho do adulto: depois do disparo o servico nativo
  // manda a posicao do aparelho levado a cada 20s -- mas com a tela travada no
  // bolso do ladrao o app esta em segundo plano, e o servico (specialUse) so
  // recebe posicao com "o tempo todo". Visto no aparelho em 2026-12-06: as 3
  // primeiras posicoes sairam porque o app estava aberto; o log nativo ja
  // dizia "ACCESS_BACKGROUND_LOCATION nao concedida". Texto proprio: quem arma
  // o Modo Guarda pode nem estar em viagem nem ter criancas.
  if (!emViagem && !modoCrianca && antifurtoArmado && permissao === "whenInUse") {
    problemas.push({ id: "antifurtoLocation", severidade: "degrada", resolver: pedirLocalizacaoSempre });
  }
  // ALERTAS DE ZONA (Geofencing API, sem o FGS 24 h): o registro das cercas
  // exige "o tempo todo" -- com "so enquanto usa" o nativo se recusa a registrar
  // ("no-permission") e a familia deixa de ser avisada da chegada/saida com o app
  // fechado. NAO fica atras de modoCrianca: um adulto com zonas valendo para ele
  // tem a mesma dependencia. `degrada`: com o app aberto o aviso ainda sai pelo
  // relato normal de posicao. Quando outro item JA pede a mesma permissao
  // (viagem, crianca, Modo Guarda) nao repete a causa -- o toque resolve todos.
  if (
    zonasAtivas &&
    permissao === "whenInUse" &&
    !problemas.some((p) => p.id === "locationBackground" || p.id === "antifurtoLocation")
  ) {
    problemas.push({ id: "zonesBackground", severidade: "degrada", resolver: pedirLocalizacaoSempre });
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
          // Divulgacao em destaque (+ guia de "Configuracao restrita" no Android
          // 13+) ANTES dos Ajustes -- nunca abrir a acessibilidade direto.
          problemas.push({
            id: "accessibility",
            severidade: "critica",
            resolver: () => void requestAccessibility({ restricted: true }),
          });
          break;
        case "granted_not_running":
          problemas.push({
            id: "accessibilityDead",
            severidade: "critica",
            resolver: () => void requestAccessibility({ restricted: false }),
          });
          break;
        case "unknown":
          problemas.push({ id: "accessibilityUnknown", severidade: "degrada" });
          break;
        case "running":
          break;
      }
      if (!AppBlock.hasUsageAccess()) {
        problemas.push({ id: "usageAccess", severidade: "critica", resolver: () => void requestUsageAccess() });
      }
      if (!AppBlock.isDeviceAdminActive()) {
        problemas.push({ id: "deviceAdmin", severidade: "degrada", resolver: () => void requestParentalDeviceAdmin() });
      }
    }
    // --- Antifurto (Modo Guarda) num aparelho que NAO e de crianca.
    //
    // D10 (2026-12-06): num aparelho ADULTO a trava de tela e feita pelo Device
    // Admin (`DevicePolicyManager.lockNow()`, politica force-lock), NAO pela
    // acessibilidade -- assim a declaracao de acessibilidade na Play fica so em
    // "controle parental". Por isso a checagem aqui e a do administrador.
    //
    // Historico (13/09): a checagem de acessibilidade vivia dentro de
    // `if (modoCrianca)`; o antifurto criou a dependencia num aparelho adulto e o
    // diagnostico nao acompanhou: a home dizia "Protecao completa" com a trava
    // inoperante e o alarme disparava sem travar a tela. Mesma regra agora, com o
    // mecanismo novo: o que mede e o que o lockNow() de fato usa.
    //
    // `critica`: a sirene ainda toca, mas a promessa do Modo Guarda e que o
    // ladrao fique com um aparelho TRAVADO. Prometer isso na tela e nao
    // entregar e o defeito que este diagnostico existe para impedir.
    //
    // Aparelho de CRIANCA com Modo Guarda: usa o que ja estiver ativo
    // (acessibilidade rodando ou administrador); o aviso de acessibilidade /
    // administrador do proprio modo crianca (acima) ja cobre o caso.
    if (!modoCrianca && antifurtoArmado) {
      if (!AppBlock.isDeviceAdminActive()) {
        problemas.push({
          id: "antifurtoLock",
          severidade: "critica",
          // Divulgacao PROPRIA do antifurto (texto separado do parental).
          resolver: () => void requestAntifurtoLock(),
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
      // wakeAppForSos depende disso).
      //
      // Desde 2026-12-06 o proprio servico nativo manda o SOS (token restrito,
      // ver features/sos/antifurtoRemote.ts). Entao medir o RESULTADO: com o
      // token valido no nativo, o alerta a familia sai mesmo sem tela cheia --
      // o que se perde e so a tela do alarme por cima do bloqueio (para
      // cancelar um alarme falso e preciso abrir o app). O aviso antigo
      // ("sua familia NAO recebe") passou a mentir nesse caso, visto no
      // aparelho. Sem token E sem tela cheia, ele continua verdadeiro.
      if (!AppBlock.canUseFullScreenIntent()) {
        problemas.push({
          id: AppBlock.hasAntifurtoRemote() ? "antifurtoScreen" : "antifurtoSos",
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

    // --- "Sinal Alto" (toque remoto): a notificacao em tela cheia do toque.
    //
    // `degrada`: o que acontece DE FATO sem a permissao e que o som toca (sirene
    // nativa, STREAM_ALARM), a notificacao heads-up aparece e o botao "Estou bem"
    // funciona na tela bloqueada -- so a tela grande por cima do bloqueio some.
    // Push e economia de bateria, de que o toque TAMBEM depende, ja sao cobrados
    // abaixo/acima para qualquer perfil. Quando o Modo Guarda ja pede a MESMA
    // permissao, nao repete a causa: um toque resolve os dois.
    if (
      (modoCrianca || aceitaToque) &&
      !AppBlock.canUseFullScreenIntent() &&
      !problemas.some((p) => p.id === "antifurtoScreen" || p.id === "antifurtoSos")
    ) {
      problemas.push({
        id: "ringScreen",
        severidade: "degrada",
        resolver: AppBlock.requestFullScreenIntentPermission,
      });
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
    // Autostart da MIUI/HyperOS desligado: o sistema RECUSA relancar o app
    // depois de uma atualizacao (MY_PACKAGE_REPLACED), de um reboot
    // (BOOT_COMPLETED) e no alarme do watchdog. Medido em 2026-12-06: apos
    // atualizar o app, o detector do Modo Guarda nao voltou -- "process is not
    // permitted to auto start". So entra quando a leitura e CERTA ("denied");
    // "unknown" (outra marca, leitura barrada) nao vira aviso.
    // `critica` onde algo precisa rodar sozinho (Modo Guarda, crianca): a
    // protecao morre na proxima atualizacao automatica, sem ninguem saber.
    if (AppBlock.autostartState() === "denied") {
      problemas.push({
        id: "autostart",
        severidade: antifurtoArmado || modoCrianca ? "critica" : "degrada",
        resolver: AppBlock.openAutostartSettings,
      });
    }
    if (!AppBlock.isExemptFromHibernation()) {
      problemas.push({ id: "hibernation", severidade: "degrada", resolver: AppBlock.openHibernationSettings });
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
    // Negada: com o Android 13+ ainda ha UMA segunda chance (priming + pedido);
    // depois da negativa permanente o mesmo fluxo abre os Ajustes.
    problemas.push({ id: "push", severidade: "critica", resolver: () => void requestPushWithPriming() });
  } else if (push === "undetermined") {
    problemas.push({ id: "pushUndetermined", severidade: "critica", resolver: () => void requestPushWithPriming() });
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
    // Web nao tem o degrau "so enquanto usa". Android E iOS tem: no iPhone o
    // segundo plano (presenca, viagem) exige "Sempre"; sem medir, o cartao diria
    // "Protecao completa" com o compartilhamento parando ao fechar o app.
    if (Platform.OS !== "android" && Platform.OS !== "ios") return "always";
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

/** "Permitir o tempo todo": a divulgacao do segundo plano e o pedido (ou os
 *  Ajustes, na negativa permanente) vivem em `requestLocationAlways`. */
function pedirLocalizacaoSempre(): void {
  void requestLocationAlways();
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
