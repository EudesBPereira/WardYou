import { useEffect, useRef, useState } from "react";
import { Modal, View, BackHandler, Platform } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import * as Network from "expo-network";
import * as Linking from "expo-linking";
import { sirenScreen } from "./useSirenGuard";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useAudioPlayer, setAudioModeAsync } from "expo-audio";
import * as AppBlock from "@modules/app-block";
import { Text, Button } from "@/components/ui";
import { hasDeviceAuth, authenticateBiometric } from "@/services/auth/biometrics";
import { useAppLock } from "@/stores/appLock";

const SIREN_SOUND = require("../../../assets/sounds/siren.wav");
const KEEP_AWAKE_TAG = "wardyou-antifurto";
// Enough time for the fire-and-forget SOS request to leave before the device
// locks (the app keeps running in background after the lock). No longer
// covering "give the siren time to start" — AppBlock.startSiren() (Android)
// is synchronous and confirmed before this timer is even scheduled; see the
// call site below.
const LOCK_DELAY_MS = 1_200;
// Janela de arrependimento antes de QUALQUER coisa acontecer. O gatilho e um
// acelerometro: derrubar o telefone, jogar a mochila no banco do carro ou uma
// freada brusca produzem o mesmo pico que um arranque de ladrao. Sem esta
// janela, um tropeco vira sirene no maximo + tela travada + alerta de
// emergencia para a familia inteira -- e um alarme falso desses custa caro
// duas vezes: o susto agora, e a desconfianca no proximo alarme, que pode ser
// real. 5s e curto o bastante para nao dar ao ladrao tempo util (ele nao sabe
// a senha) e longo o bastante para o dono, que esta com o aparelho na mao,
// cancelar.
const GRACE_SECONDS = 5;

export interface AntifurtoAlarmOverlayProps {
  visible: boolean;
  soundEnabled: boolean;
  /** @param canceladoNaJanela true quando o dono cancelou DENTRO da janela de
   *  arrependimento, ou seja, foi alarme falso -- o chamador deve fechar o SOS
   *  que ja saiu. Depois da janela vem false: o alarme tocou de verdade e o
   *  SOS fica aberto para o dono decidir. */
  onDismiss: (canceladoNaJanela: boolean) => void;
  /** Omit when the caller already triggered the SOS itself (manual hold
   *  button) — only rush-detection needs the overlay to fire it. */
  onTriggerSos?: () => void;
  /** The SOS fired by this alarm was accepted by the server. Without it the
   *  screen said "sending the alert..." forever, even after it went out. */
  sosSent?: boolean;
  /** Rush-detection (theft) path: also lock the device like the power button —
   *  the thief can't reach banking apps without the owner's device auth.
   *  Never set for the manual SOS hold (the owner is holding the phone). */
  lockOnActivate?: boolean;
  /** Epoch ms of a NATIVE detection (AppBlockAntifurtoService, Fase 2 —
   *  2026-09-13, Android only) that already locked the screen and armed the
   *  siren — via its own native wall clock — before this component ever
   *  mounted (see app/antifurto-triggered.tsx). When set, this component
   *  must NOT call AppBlock.lockScreen()/startSirenDelayed() again: doing so
   *  would push the real 5s deadline further out every time JS took a moment
   *  to wake up, weakening the window instead of just drawing it. It only
   *  shows the (cosmetic) countdown seeded from this instant and fires the
   *  SOS, which needs network + an auth token only JS has. Undefined/null
   *  (the manual-hold and iOS rush-detection paths) keeps the old behavior:
   *  this component arms the lock/siren itself, from `Date.now()`. */
  nativeArmedAtMs?: number | null;
}

/**
 * Antifurto alarm (see docs/antifurto.md): full-screen, hard to dismiss
 * (Android back is swallowed), keeps the screen on, plays a siren, and fires
 * the real SOS once. With `lockOnActivate` (snatch detection) it also locks
 * the device via the accessibility service (Fase 2 "trava real", no Device
 * Admin needed) — the owner dismisses it with the device authentication
 * (biometrics, falling back to the device PIN/pattern via the OS prompt).
 *
 * On Android the siren itself is fully NATIVE (AppBlock.startSiren(), see
 * AppBlockSirenPlayer.kt) as of 2026-09-12, not expo-audio — a field report
 * found the JS/expo-audio siren silent about half the time (an unawaited
 * `setAudioModeAsync()` racing `player.play()` against the screen lock) and
 * with no defense against the physical volume-down button. The native path
 * fixes both: `startSiren()` is synchronous and does not return until the
 * siren is genuinely audible (see below), and it re-asserts STREAM_ALARM to
 * max in a loop that keeps running after the screen locks — independent of
 * this component, the RN bridge, or JS timers (which the OS can pause once
 * the Activity is backgrounded; confirmed 2026-09-12 as the cause of a
 * separate bug the same day). iOS still uses the expo-audio path below
 * (no native module there yet) with the same known limits as before.
 */
export function AntifurtoAlarmOverlay({
  visible,
  soundEnabled,
  onDismiss,
  onTriggerSos,
  sosSent = false,
  lockOnActivate = false,
  nativeArmedAtMs = null,
}: AntifurtoAlarmOverlayProps) {
  const { t } = useTranslation();
  const [offline, setOffline] = useState(false);
  const player = useAudioPlayer(SIREN_SOUND);
  const sosFiredRef = useRef(false);
  const lockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const graceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** Janela de arrependimento no iOS (no Android ela mora no nativo). */
  const sirenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // O alarme ja disparou nesta abertura? O efeito B depende de soundEnabled,
  // entao sem esta trava alternar aquele toggle com o alarme tocando
  // reiniciaria a sirene e reagendaria a trava de tela.
  // Relogio de parede da abertura. A contagem na tela e cosmetica e pode
  // congelar com a Activity em segundo plano; isto nao congela, entao e ele
  // quem decide se um cancelamento aconteceu DENTRO da janela.
  const openedAtRef = useRef(0);
  /** Este overlay chegou a ficar visivel nesta montagem? Ver a guarda na
   *  limpeza abaixo -- e o que impede a montagem inicial de cancelar um
   *  alarme armado pelo detector nativo. */
  const ficouVisivelRef = useRef(false);
  // Segundos restantes da janela de arrependimento. Enquanto for > 0 nada
  // disparou ainda: sem sirene, sem SOS e sem travar a tela.
  const [graceLeft, setGraceLeft] = useState(GRACE_SECONDS);
  const [biometricAvailable, setBiometricAvailable] = useState(false);

  useEffect(() => {
    if (Platform.OS !== "android" || !visible) return undefined;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [visible]);

  useEffect(() => {
    sirenScreen.alarmVisible = visible;
    useAppLock.getState().setAlarmOpen(visible);
    return () => {
      sirenScreen.alarmVisible = false;
      useAppLock.getState().setAlarmOpen(false);
    };
  }, [visible]);

  useEffect(() => {
    if (visible) {
      activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    } else {
      deactivateKeepAwake(KEEP_AWAKE_TAG);
    }
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG);
    };
  }, [visible]);

  // Abertura e fechamento: roda a contagem regressiva, e limpa tudo na saida.
  useEffect(() => {
    if (!visible) {
      // So limpa se este componente CHEGOU a ficar visivel. Sem esta guarda, a
      // montagem inicial (visible=false, antes de o parametro do deep link
      // chegar) executava a limpeza e chamava stopSiren() -- que cancela o
      // disparo AGENDADO pelo AppBlockAntifurtoService momentos antes. Como o
      // overlay, por desenho, nao rearma quando veio do nativo
      // (nativeArmedAtMs), a sirene ficava cancelada para sempre.
      //
      // Sintoma em aparelho (13/09): a tela do alarme aparecia com o app
      // fechado, mas nenhum som saia. No logcat via-se "sirene armada=true" e
      // o "disparo atrasado executou" NUNCA aparecia -- o agendamento tinha
      // sido cancelado no meio. Uma limpeza nao pode desligar um alarme que
      // ela mesma nao ligou.
      if (!ficouVisivelRef.current) return undefined;
      ficouVisivelRef.current = false;
      sosFiredRef.current = false;
      setGraceLeft(GRACE_SECONDS);
      if (lockTimerRef.current) {
        clearTimeout(lockTimerRef.current);
        lockTimerRef.current = null;
      }
      if (graceTimerRef.current) {
        clearInterval(graceTimerRef.current);
        graceTimerRef.current = null;
      }
      if (sirenTimerRef.current) {
        clearTimeout(sirenTimerRef.current);
        sirenTimerRef.current = null;
      }
      if (Platform.OS === "android") {
        AppBlock.stopSiren();
      } else {
        player.pause();
        // Back to a foreground-only audio session once the alarm is off.
        setAudioModeAsync({ shouldPlayInBackground: false }).catch(() => {});
      }
      return undefined;
    }
    // Relogio de parede da deteccao: se um detector NATIVO ja disparou (ver
    // nativeArmedAtMs acima), usa o instante REAL da deteccao -- nao o
    // instante em que este componente conseguiu montar, que pode vir varios
    // segundos depois (deep link + cold start do JS). Sem isto a contagem
    // reiniciaria do zero toda vez que o JS demorasse a acordar, e
    // "dentroDaJanela" em unlockWithBiometric ficaria errado.
    ficouVisivelRef.current = true;
    openedAtRef.current = nativeArmedAtMs ?? Date.now();
    // O aviso de "sem internet" aparece JA: se o alerta nao vai conseguir
    // sair, o dono precisa saber disso antes do barulho.
    Network.getNetworkStateAsync()
      .then((state) => setOffline(!(state.isConnected && state.isInternetReachable)))
      .catch(() => setOffline(false));

    // Contagem apenas COSMETICA, recalculada a cada tick a partir do relogio
    // de parede (openedAtRef) em vez de so decrementar -- assim ela reflete o
    // tempo REAL decorrido mesmo se um tick de JS atrasar ou for perdido. O
    // prazo de verdade e o do nativo (ver startSirenDelayed): a tela e
    // trancada ja, a Activity vai para segundo plano, e o Android pode
    // congelar este setInterval. Se isso acontecer, o numero na tela para --
    // a sirene, nao.
    const tick = () => setGraceLeft(Math.max(0, GRACE_SECONDS - Math.floor((Date.now() - openedAtRef.current) / 1_000)));
    tick();
    graceTimerRef.current = setInterval(tick, 1_000);

    // O SOS sai AGORA, nao no fim da janela. Ele e silencioso, entao nao
    // denuncia ninguem, e adia-lo dependeria de um timer de JS que pode
    // congelar com a tela trancada -- um roubo de verdade ficaria sem aviso.
    // Alarme falso e recuperavel (cancelar dentro da janela fecha o SOS, e o
    // TTL de 6h fecha o que escapar); roubo sem alerta, nao.
    if (!sosFiredRef.current && onTriggerSos) {
      sosFiredRef.current = true;
      onTriggerSos();
    }

    if (soundEnabled && nativeArmedAtMs) {
      // O detector nativo (AppBlockAntifurtoService) ja armou a sirene antes
      // deste componente montar. Rearmar com os 5s CHEIOS empurraria o disparo
      // verdadeiro para mais tarde toda vez que o JS demorasse a acordar -- o
      // oposto do que a janela deveria fazer. Entao rearma-se com o tempo
      // RESTANTE, que aterrissa no mesmo instante de relogio de parede.
      //
      // Por que rearmar, se o nativo ja armou: em 13/09 a limpeza deste mesmo
      // componente, rodando na montagem inicial (visible=false), chamava
      // stopSiren() e cancelava o agendamento nativo -- o alarme aparecia na
      // tela e nenhum som saia. Aquilo foi corrigido na raiz (ver a guarda
      // ficouVisivelRef acima), mas um alarme de seguranca nao deve depender de
      // um unico ponto: rearmar com o restante e barato, idempotente, e
      // sobrevive a qualquer outro caminho que venha a cancelar o agendamento.
      const decorrido = Date.now() - nativeArmedAtMs;
      const restante = GRACE_SECONDS * 1_000 - decorrido;
      if (restante > 0) {
        AppBlock.nativeLog("wardyou-antifurto", `overlay do nativo: reassegurando sirene em ${restante}ms`);
        AppBlock.startSirenDelayed(restante);
      } else {
        // Carimbo VELHO -- nao rearmar. A partir do segundo disparo numa mesma
        // sessao o app pode reaproveitar o `at` do disparo anterior (o deep
        // link nao renavega quando a tela ja esta montada). Com um carimbo de
        // um minuto atras o "restante" dava 0, e rearmar com 0 fazia a sirene
        // tocar NA HORA -- destruindo justamente a janela de arrependimento
        // que o detector nativo tinha acabado de armar corretamente com 5s.
        //
        // Medido no aparelho em 13/09: primeiro disparo "reassegurando em
        // 4788ms" e som 5,2s depois (certo); segundo e terceiro
        // "reassegurando em 0ms" e som imediato (errado).
        //
        // Quando o restante nao e positivo, quem manda e o nativo: ele sempre
        // arma com os 5s cheios a cada TRIGGER, e nao precisa da nossa ajuda.
        AppBlock.nativeLog("wardyou-antifurto", `overlay do nativo: carimbo velho (${decorrido}ms) -- nao rearmando, o nativo ja armou`);
      }
    } else if (soundEnabled) {
      if (Platform.OS === "android") {
        // Arma a sirene para daqui a GRACE_SECONDS. O foreground service sobe
        // imediatamente; so o audio espera. Um APK anterior a 2026-09-13 nao
        // tem startSirenDelayed -- nesse caso toca na hora, sem janela, que e
        // o comportamento antigo e ainda assim melhor que silencio.
        const armed = AppBlock.startSirenDelayed(GRACE_SECONDS * 1_000);
        if (!armed) {
          AppBlock.nativeLog("wardyou-antifurto", "startSirenDelayed indisponivel; tocando sem janela");
          AppBlock.startSiren();
        }
      } else {
        // iOS: no native siren module yet — same expo-audio path as before.
        // Background-capable session BEFORE play, so the siren survives the
        // screen lock below (and the thief pocketing the phone). No
        // setActiveForLockScreen on purpose: lockscreen media controls would
        // hand the thief a pause button.
        setAudioModeAsync({
          shouldPlayInBackground: true,
          playsInSilentMode: true,
          interruptionMode: "doNotMix",
        }).catch(() => {});
        player.loop = true;
        player.volume = 1;
        // Mesma janela de arrependimento do Android, so que em JS. Aqui isso e
        // seguro: lockOnActivate (a trava de tela) e exclusivo do Android,
        // entao no iOS o app continua em primeiro plano e este timer nao
        // corre o risco de ser congelado. Cancelar limpa o timer na saida,
        // entao a sirene nem chega a comecar.
        sirenTimerRef.current = setTimeout(() => {
          player.play();
        }, GRACE_SECONDS * 1_000);
      }
    }
    if (lockOnActivate && Platform.OS === "android" && !nativeArmedAtMs) {
      // A tela tranca JA -- a contagem corre com o aparelho bloqueado.
      // Deixar a tela aberta durante os 5s daria ao ladrao, que esta com o
      // telefone na mao, exatamente a janela de que ele precisa para fechar o
      // app ou desligar o aparelho antes de qualquer barulho. Com a tela
      // trancada ele nao alcanca nem as Configuracoes.
      // O dono cancela desbloqueando (biometria do proprio aparelho, ~1s) e
      // tocando em cancelar -- por isso o botao nao pede biometria de novo
      // durante a janela: quem chegou a ver esta tela ja se autenticou.
      // O atraso curto continua existindo so para o pedido de SOS sair do
      // aparelho antes de a tela travar.
      //
      // nativeArmedAtMs presente = AppBlockAntifurtoService ja chamou
      // AppBlock.lockScreen() (via AppBlockLock.lockNow) antes deste
      // componente montar -- travar de novo aqui seria so redundante, mas
      // pular deixa claro que o nativo e quem manda nesse caminho.
      lockTimerRef.current = setTimeout(() => {
        AppBlock.lockScreen();
      }, LOCK_DELAY_MS);
    }
    return () => {
      if (graceTimerRef.current) {
        clearInterval(graceTimerRef.current);
        graceTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, soundEnabled]);

  // A autenticacao do aparelho e a UNICA forma de desligar: so o dono passa por
  // ela, e o SO ja cai para PIN/padrao do aparelho se a digital falhar. Nao ha
  // PIN proprio do app (removido em 2026-09-09 — era um segredo a mais, em texto
  // puro, mais fraco que o do SO).
  useEffect(() => {
    // hasDeviceAuth, nao getBiometricSupport: um aparelho com PIN e sem
    // digital cadastrada AUTENTICA o dono do mesmo jeito, porque o prompt do
    // SO aceita PIN/padrao. Usar so biometria aqui marcava esses aparelhos
    // como "nao consegue autenticar" sem motivo.
    if (visible) hasDeviceAuth().then(setBiometricAvailable);
  }, [visible]);

  /**
   * Desligar o alarme. NUNCA desabilitar este caminho.
   *
   * Ate 13/09 o botao era `disabled={!biometricAvailable}` -- o UNICO jeito de
   * calar a sirene ficava inerte enquanto a checagem nativa nao resolvesse, e
   * para sempre se ela falhasse ou se o Android tivesse bloqueado o sensor de
   * digital por tentativas repetidas (que e exatamente o que acontece com quem
   * esta tentando desligar um alarme). O fundador ficou presa a uma sirene que
   * nao desligava. E a mesma armadilha ja documentada em AppLockGate ("um
   * botao desabilitado tranca o dono para fora") -- a licao nao tinha sido
   * aplicada aqui.
   *
   * Agora: o toque sempre chama. Quem decide e a autenticacao do SO, que
   * aceita PIN/padrao alem da digital (disableDeviceFallback: false). E se o
   * aparelho nao tem COMO autenticar ninguem, desligamos sem autenticacao --
   * um alarme impossivel de calar e pior que um alarme que o ladrao poderia
   * calar num aparelho que, por definicao, nao tem tranca nenhuma.
   */
  async function unlockWithBiometric() {
    // Dentro da janela, ver esta tela ja significa ter passado pelo desbloqueio
    // do aparelho (ele foi trancado no instante da deteccao). Pedir biometria
    // de novo gastaria metade dos 5s em prompts. Depois da janela -- alarme
    // tocando -- volta a exigir, como antes.
    const dentroDaJanela = Date.now() - openedAtRef.current < GRACE_SECONDS * 1_000;
    if (dentroDaJanela) {
      onDismiss(true);
      return;
    }
    if (!biometricAvailable) {
      // Aparelho sem digital E sem tranca de tela: exigir autenticacao aqui
      // seria criar um alarme que o proprio dono nao consegue calar.
      onDismiss(false);
      return;
    }
    if (await authenticateBiometric(t("antifurto.biometricPrompt"))) {
      // The same device authentication the app lock asks for: don't ask again.
      useAppLock.getState().unlock();
      onDismiss(false);
    }
  }

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={() => {}}>
      <View className="flex-1 items-center justify-center gap-6 bg-danger-500 px-6">
        <Ionicons name={graceLeft > 0 ? "time" : "alert-circle"} size={64} color="#FFFFFF" />
        <Text variant="h1" color="inverse" className="text-center">
          {graceLeft > 0 ? t("antifurto.graceTitle") : t("antifurto.alarmTitle")}
        </Text>
        {graceLeft > 0 ? (
          <>
            {/* O numero grande e o ponto: quem derrubou o telefone precisa
                entender em meio segundo que da tempo de cancelar. */}
            <Text variant="h1" color="inverse" className="text-center text-6xl">
              {graceLeft}
            </Text>
            <Text variant="body" color="inverse" className="text-center opacity-90">
              {t("antifurto.graceBody")}
            </Text>
          </>
        ) : (
          <Text variant="body" color="inverse" className="text-center opacity-90">
            {sosSent ? t("antifurto.alarmBodySent") : t("antifurto.alarmBody")}
          </Text>
        )}

        {offline ? (
          <View className="w-full gap-2 rounded-2xl bg-black/20 p-4">
            <Text variant="body-strong" color="inverse">
              {t("antifurto.offlineTitle")}
            </Text>
            <Text variant="caption" color="inverse" className="opacity-90">
              {t("antifurto.offlineBody")}
            </Text>
            <Button label={t("antifurto.openSettings")} variant="secondary" onPress={() => Linking.openSettings()} />
          </View>
        ) : null}

        <Button
          label={graceLeft > 0 ? t("antifurto.graceCancel") : t("antifurto.biometricUnlock")}
          variant="secondary"
          icon="finger-print"
          onPress={unlockWithBiometric}
        />
      </View>
    </Modal>
  );
}
