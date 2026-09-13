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
  onDismiss: () => void;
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
  // O alarme ja disparou nesta abertura? O efeito B depende de soundEnabled,
  // entao sem esta trava alternar aquele toggle com o alarme tocando
  // reiniciaria a sirene e reagendaria a trava de tela.
  const alarmFiredRef = useRef(false);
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
      alarmFiredRef.current = false;
      setGraceLeft(GRACE_SECONDS);
      if (lockTimerRef.current) {
        clearTimeout(lockTimerRef.current);
        lockTimerRef.current = null;
      }
      if (graceTimerRef.current) {
        clearInterval(graceTimerRef.current);
        graceTimerRef.current = null;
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
    // O aviso de "sem internet" aparece JA, durante a contagem: se o alerta
    // nao vai conseguir sair, o dono precisa saber disso antes do barulho.
    Network.getNetworkStateAsync()
      .then((state) => setOffline(!(state.isConnected && state.isInternetReachable)))
      .catch(() => setOffline(false));
    setGraceLeft(GRACE_SECONDS);
    graceTimerRef.current = setInterval(() => {
      setGraceLeft((left) => (left <= 1 ? 0 : left - 1));
    }, 1_000);
    return () => {
      if (graceTimerRef.current) {
        clearInterval(graceTimerRef.current);
        graceTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Efeito B: a janela acabou e ninguem cancelou -- agora sim dispara tudo.
  // Ate aqui o aparelho nao fez barulho, nao travou e nao avisou ninguem.
  useEffect(() => {
    if (!visible || graceLeft > 0 || alarmFiredRef.current) return;
    alarmFiredRef.current = true;
    if (graceTimerRef.current) {
      clearInterval(graceTimerRef.current);
      graceTimerRef.current = null;
    }
    if (!sosFiredRef.current && onTriggerSos) {
      sosFiredRef.current = true;
      onTriggerSos();
    }
    if (soundEnabled) {
      if (Platform.OS === "android") {
        // Synchronous native call — by the time this returns, the siren is
        // either genuinely playing (see AppBlockSirenPlayer.kt) or it
        // definitively failed to start. Either way there is nothing left to
        // race against the lock scheduled below.
        const started = AppBlock.startSiren();
        if (!started) AppBlock.nativeLog("wardyou-antifurto", "startSiren() failed");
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
        player.play();
      }
    }
    if (lockOnActivate && Platform.OS === "android") {
      // A trava continua sendo parte do desenho -- so deixou de acontecer
      // ANTES da janela de arrependimento. Travar durante a contagem gastaria
      // justamente o tempo que a contagem existe para dar: o dono teria que
      // desbloquear o aparelho para so entao cancelar, e os 5s viram 2.
      // Depois da contagem o comportamento e o mesmo de antes, inclusive este
      // atraso curto, que da ao pedido de SOS tempo de sair do aparelho antes
      // de a tela travar.
      lockTimerRef.current = setTimeout(() => {
        AppBlock.lockScreen();
      }, LOCK_DELAY_MS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, graceLeft, soundEnabled]);

  // A autenticacao do aparelho e a UNICA forma de desligar: so o dono passa por
  // ela, e o SO ja cai para PIN/padrao do aparelho se a digital falhar. Nao ha
  // PIN proprio do app (removido em 2026-09-09 — era um segredo a mais, em texto
  // puro, mais fraco que o do SO).
  useEffect(() => {
    if (visible) getBiometricSupport().then((s) => setBiometricAvailable(s.available));
  }, [visible]);

  async function unlockWithBiometric() {
    if (await authenticateBiometric(t("antifurto.biometricPrompt"))) onDismiss();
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
