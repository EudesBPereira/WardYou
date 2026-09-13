import { useEffect, useRef, useState } from "react";
import { Modal, View, BackHandler, Platform } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import * as Network from "expo-network";
import * as Linking from "expo-linking";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useAudioPlayer, setAudioModeAsync } from "expo-audio";
import * as AppBlock from "@modules/app-block";
import { Text, Button } from "@/components/ui";
import { getBiometricSupport, authenticateBiometric } from "@/services/auth/biometrics";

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
  /** Rush-detection (theft) path: also lock the device like the power button —
   *  the thief can't reach banking apps without the owner's device auth.
   *  Never set for the manual SOS hold (the owner is holding the phone). */
  lockOnActivate?: boolean;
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
export function AntifurtoAlarmOverlay({ visible, soundEnabled, onDismiss, onTriggerSos, lockOnActivate = false }: AntifurtoAlarmOverlayProps) {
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
    openedAtRef.current = Date.now();
    // O aviso de "sem internet" aparece JA: se o alerta nao vai conseguir
    // sair, o dono precisa saber disso antes do barulho.
    Network.getNetworkStateAsync()
      .then((state) => setOffline(!(state.isConnected && state.isInternetReachable)))
      .catch(() => setOffline(false));

    // Contagem apenas COSMETICA. O prazo de verdade e o do nativo (ver
    // startSirenDelayed): a tela e trancada ja, a Activity vai para segundo
    // plano, e o Android pode congelar este setInterval. Se isso acontecer,
    // o numero na tela para -- a sirene, nao.
    setGraceLeft(GRACE_SECONDS);
    graceTimerRef.current = setInterval(() => {
      setGraceLeft((left) => (left <= 1 ? 0 : left - 1));
    }, 1_000);

    // O SOS sai AGORA, nao no fim da janela. Ele e silencioso, entao nao
    // denuncia ninguem, e adia-lo dependeria de um timer de JS que pode
    // congelar com a tela trancada -- um roubo de verdade ficaria sem aviso.
    // Alarme falso e recuperavel (cancelar dentro da janela fecha o SOS, e o
    // TTL de 6h fecha o que escapar); roubo sem alerta, nao.
    if (!sosFiredRef.current && onTriggerSos) {
      sosFiredRef.current = true;
      onTriggerSos();
    }

    if (soundEnabled) {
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
    if (lockOnActivate && Platform.OS === "android") {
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
    if (visible) getBiometricSupport().then((s) => setBiometricAvailable(s.available));
  }, [visible]);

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
    if (await authenticateBiometric(t("antifurto.biometricPrompt"))) onDismiss(false);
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
            {t("antifurto.alarmBody")}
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
          disabled={!biometricAvailable}
        />
      </View>
    </Modal>
  );
}
