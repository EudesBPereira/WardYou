import { useEffect, useRef, useState } from "react";
import { View, Alert, AppState, Platform } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/theme";
import {
  ScreenContainer,
  Text,
  Card,
  ListItem,
  Toggle,
  Button,
  HoldButton,
} from "@/components/ui";
import * as AppBlock from "@modules/app-block";
import { getBiometricSupport } from "@/services/auth/biometrics";
import { confirmSensitive } from "@/services/auth/confirmSensitive";
import { getPositionSafe } from "@/services/location/locationService";
import { useMyFamilies, useReportLocation } from "@/features/family/queries";
import { useActiveSos, useTriggerSos, useCloseSos, useIncomingSos, useAcknowledgeSos } from "@/features/sos/queries";
import { useAntifurtoStore } from "@/stores/antifurto";
import { useRushDetection } from "@/features/sos/useRushDetection";
import { AntifurtoAlarmOverlay } from "@/features/sos/AntifurtoAlarmOverlay";

// Quanto o alerta espera pelo GPS antes de sair sem ele. Curto de proposito:
// a posicao e um enriquecimento, o alerta e que e a obrigacao. Se o fix chegar
// depois, fireSos o envia em seguida.
const LOCATION_HEADSTART_MS = 2500;

export default function SosScreen() {
  const { t } = useTranslation();
  const { data: families = [] } = useMyFamilies();
  const { data: activeSos = [] } = useActiveSos();
  const trigger = useTriggerSos();
  const close = useCloseSos();
  const { data: incomingSos = [] } = useIncomingSos();
  const acknowledge = useAcknowledgeSos();
  const reportLocation = useReportLocation();

  const { armed, soundEnabled, hydrated, setArmed, setSoundEnabled } = useAntifurtoStore();
  const [alarmActive, setAlarmActive] = useState(false);
  // Whether the alarm overlay still needs to fire the SOS itself: true when
  // rush-detection opened it (nothing has posted yet), false when the manual
  // hold button opened it (already posted — avoids a duplicate SOS event).
  const [alarmShouldFireSos, setAlarmShouldFireSos] = useState(false);
  // Id do SOS que o alarme do antifurto disparou, para poder fecha-lo se o
  // dono cancelar dentro da janela de arrependimento.
  const alarmSosIdRef = useRef<string | null>(null);
  // Epoch ms de uma deteccao NATIVA (AppBlockAntifurtoService, ver
  // app/antifurto-triggered.tsx) que ja travou a tela e armou a sirene antes
  // de qualquer JS rodar. Quando presente, o overlay NAO deve travar/armar de
  // novo (ver AntifurtoAlarmOverlay `nativeArmedAtMs`) — so mostrar a
  // contagem e disparar o SOS, que so o JS consegue.
  const [alarmNativeArmedAt, setAlarmNativeArmedAt] = useState<number | null>(null);

  // Sincroniza o estado nativo (SharedPreferences, sobrevive a reboot e a
  // fechar o app) com o que o store JS ja tinha persistido, no primeiro
  // hydrate desta sessao — cobre tanto uma sessao nova quanto um upgrade a
  // partir de uma versao anterior a este fix, onde "armado" so existia em JS.
  useEffect(() => {
    if (hydrated && Platform.OS === "android") {
      // Ordem importa: grava o pref de som ANTES de (potencialmente) armar o
      // detector -- setAntifurtoArmed(true) pode subir o foreground service
      // na mesma chamada, e uma leitura de acelerometro que caia bem nesse
      // instante deve ver o pref de som ja correto, nao o default (true).
      AppBlock.setAntifurtoSoundEnabled(soundEnabled);
      AppBlock.setAntifurtoArmed(armed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  // wardyou://antifurto-triggered?at=... (ver app/antifurto-triggered.tsx),
  // repassado aqui como query param em vez de duplicar estado num store — o
  // nativo ja travou a tela e armou a sirene; so falta o SOS, que precisa de
  // rede e do token de sessao desta tela.
  const params = useLocalSearchParams<{ nativeTriggeredAt?: string }>();
  const handledNativeTriggerRef = useRef<string | null>(null);
  useEffect(() => {
    const raw = params.nativeTriggeredAt;
    if (!raw || handledNativeTriggerRef.current === raw) return;
    handledNativeTriggerRef.current = raw;
    const at = Number(raw);
    setAlarmShouldFireSos(true);
    setAlarmNativeArmedAt(Number.isFinite(at) && at > 0 ? at : Date.now());
    setAlarmActive(true);
  }, [params.nativeTriggeredAt]);

  // O Modo Guarda depende da autenticacao do aparelho: so o dono desliga o
  // alarme. Nao ha PIN proprio do app (removido em 2026-09-09) — o SO ja cai
  // para PIN/padrao do aparelho quando a digital falha.
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  useEffect(() => {
    useAntifurtoStore.getState().hydrate();
    getBiometricSupport().then((s) => setBiometricAvailable(s.available));
  }, []);

  // Whether the post-snatch screen lock can actually fire (accessibility
  // service on). Re-checked when the app regains focus, since enabling it
  // happens in OS Settings. Drives the persistent warning card below —
  // an arm-time Alert alone misses users who were already armed.
  const [lockReady, setLockReady] = useState(true);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const check = () => setLockReady(AppBlock.canLockScreen());
    check();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") check();
    });
    return () => sub.remove();
  }, []);

  const active = activeSos[0];

  async function fireSos() {
    // O alerta tem que SAIR, aconteca o que acontecer com o GPS. Antes, isto
    // esperava um fix ANTES de postar: getCurrentPositionAsync nao tem timeout
    // e rejeita com a localizacao desligada, entao uma falha de GPS abortava o
    // alerta inteiro (o catch mostrava "nao foi possivel enviar") e um fix
    // lento o atrasava indefinidamente. Um sequestro acontece dentro de um
    // carro, em movimento, sem ceu aberto -- exatamente onde o fix demora mais.
    // Entao: comeca o fix, da a ele uma pequena vantagem, envia com o que
    // chegou, e se nao chegou nada manda a posicao DEPOIS, assim que o aparelho
    // conseguir uma -- os tutores continuam recebendo ONDE.
    const fix = getPositionSafe();
    const quick = await Promise.race([
      fix,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), LOCATION_HEADSTART_MS)),
    ]);
    const criado = await trigger.mutateAsync({
      familyId: families[0]?.id,
      latitude: quick?.latitude,
      longitude: quick?.longitude,
      sendLocation: !!quick,
    });
    alarmSosIdRef.current = criado?.id ?? null;
    if (quick) return;
    // Fix atrasado: o alerta ja saiu; anexa a posicao quando ela vier.
    void fix
      .then((late) => {
        if (!late) return;
        reportLocation.mutate({
          latitude: late.latitude,
          longitude: late.longitude,
          accuracyMeters: late.accuracy,
        });
      })
      .catch(() => {});
  }

  // O SOS e SILENCIOSO, de proposito. Antes, acionar o SOS abria o overlay do
  // antifurto -- que dispara a sirene nativa no volume maximo do STREAM_ALARM,
  // reafirmado a cada 300ms, e que so se desliga com biometria. Num sequestro
  // isso denuncia a vitima e ela nem consegue calar o proprio aparelho. Quem
  // aciona um alerta de coacao precisa que NADA aconteca no bolso dele; o
  // barulho tem que sair no telefone dos tutores (push de alta prioridade no
  // canal wardyou_sos_v2, com vibracao longa e bypass do nao-perturbe).
  // A sirene continua no caminho do Modo Guarda (useRushDetection), onde o
  // aparelho foi arrancado e o barulho e justamente o ponto.
  async function handleActivate() {
    try {
      await fireSos();
    } catch {
      Alert.alert(t("sos.title"), t("sos.sendError"));
    }
  }

  // Antifurto: enquanto armado, um pico de movimento brusco abre o alarme em
  // tela cheia, que dispara o SOS.
  //
  // FIXED 2026-09-13: no Android quem detecta agora e SEMPRE o nativo
  // (AppBlockAntifurtoService, armado abaixo via AppBlock.setAntifurtoArmed)
  // — ele roda em foreground service e funciona com a tela apagada e o app
  // fechado, que era exatamente o caso que useRushDetection (JS,
  // expo-sensors) nunca conseguia cobrir (so em primeiro plano). Ver
  // useRushDetection.ts: o hook agora e no-op fora do iOS de proposito, para
  // nao detectar em dobro no Android (sirene/trava armando duas vezes,
  // SOS potencialmente duplicado).
  //
  // NAO voltar a condicionar isto a nada alem de `armed`. Ja houve um
  // `armed && !!pin` aqui que deixava o toggle ligado na tela com a deteccao
  // DESLIGADA para quem armava so com digital — protecao que se anuncia e nao
  // existe. Armar sem autenticacao do aparelho ja e bloqueado em handleArmToggle.
  useRushDetection(armed, () => {
    setAlarmShouldFireSos(true);
    setAlarmActive(true);
  });

  async function handleArmToggle(next: boolean) {
    // DESARMAR exige autenticacao: sem isso quem pega o telefone desliga o
    // antifurto antes de levar o aparelho.
    if (!next && !(await confirmSensitive(t("antifurto.confirmDisarm")))) return;
    // O alarme so se desliga com a autenticacao do aparelho (digital, e o SO ja
    // cai para PIN/padrao do proprio Android). Sem nenhuma credencial cadastrada
    // nao ha como desligar, entao nem armamos — armar seria criar um alarme que
    // o dono nao consegue calar.
    if (next && !biometricAvailable) {
      Alert.alert(t("antifurto.needsDeviceAuthTitle"), t("antifurto.needsDeviceAuthBody"));
      return;
    }
    if (next) {
      maybePromptForLockService();
      maybePromptForBatteryExemption();
    }
    setArmed(next);
    // Espelha para o nativo (AppBlockAntifurtoService) — ver o comentario
    // acima de useRushDetection. Sem isto o detector nativo nunca liga/desliga
    // e o toggle desta tela vira decoracao no Android.
    if (Platform.OS === "android") AppBlock.setAntifurtoArmed(next);
  }

  // The post-snatch screen lock rides on the WardYou accessibility service
  // (GLOBAL_ACTION_LOCK_SCREEN). Guard Mode still arms without it (alarm +
  // SOS only), so this is an offer, not a gate.
  function maybePromptForLockService() {
    if (Platform.OS !== "android" || AppBlock.canLockScreen()) return;
    Alert.alert(t("antifurto.lockPromptTitle"), t("antifurto.lockPromptBody"), [
      { text: t("antifurto.lockPromptLater"), style: "cancel" },
      { text: t("antifurto.lockPromptEnable"), onPress: () => AppBlock.openAccessibilitySettings() },
    ]);
  }

  // FIXED 2026-09-13: AppBlockAntifurtoService (the native "Modo Guarda"
  // detector) has to survive as a 24h foreground service, same as
  // AppBlockShieldService already does for parental enforcement — and that
  // battery-exemption prompt only ever lived in app/protection-setup.tsx,
  // reachable ONLY from the child-device parental setup flow. An adult
  // device arming Guard Mode with no parental features at all — the whole
  // point of antifurto — never saw it. Same reasoning as
  // maybePromptForLockService above: an offer at arm-time, not a gate.
  function maybePromptForBatteryExemption() {
    if (Platform.OS !== "android" || AppBlock.isIgnoringBatteryOptimizations()) return;
    Alert.alert(t("antifurto.batteryPromptTitle"), t("antifurto.batteryPromptBody"), [
      { text: t("antifurto.batteryPromptLater"), style: "cancel" },
      { text: t("antifurto.batteryPromptEnable"), onPress: () => AppBlock.requestIgnoreBatteryOptimizations() },
    ]);
  }

  // O alarme do antifurto dispara o SOS na hora (ver AntifurtoAlarmOverlay:
  // adia-lo dependeria de um timer de JS que pode congelar com a tela
  // trancada). Entao, se o dono cancelar DENTRO da janela, era alarme falso e
  // o SOS precisa ser desfeito -- senao todo telefone derrubado acorda a
  // familia e o alerta so morreria pelo TTL de 6h.
  function handleAlarmDismiss(canceladoNaJanela: boolean) {
    setAlarmActive(false);
    setAlarmNativeArmedAt(null);
    const id = alarmSosIdRef.current;
    alarmSosIdRef.current = null;
    if (canceladoNaJanela && id) close.mutate(id);
  }

  function handleCancel() {
    if (!active) return;
    Alert.alert(t("sos.title"), t("sos.cancelConfirm"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("sos.cancelActive"),
        style: "destructive",
        // Fecha TODOS os alertas abertos desta pessoa, nao so o primeiro.
        // "Estou em seguranca" vale para a emergencia inteira -- e enquanto
        // houver qualquer um aberto o banner continua na tela, que foi
        // exatamente o relato do fundador ("cancelar nao funciona"): ele
        // fechava um e o proximo da fila aparecia. A causa raiz (duplicacao no
        // disparo) foi fechada no servidor; isto cobre o que ja existe e
        // qualquer duplicata que escape no futuro.
        onPress: () =>
          activeSos.forEach((s) =>
            close.mutate(s.id, { onError: () => Alert.alert(t("sos.title"), t("common.genericError")) }),
          ),
      },
    ]);
  }

  return (
    <ScreenContainer tone="night">
      {/* No "SOS" heading — the tab bar + giant red button already say it.
          No instruction line either: it told the user to "select the contacts"
          and there are no contacts to select — the alert goes to the whole
          family. A screen that asks for a step that does not exist is worse
          than silence, especially this screen. */}
      {/* SOS de OUTRO membro da familia. Vem primeiro, antes do proprio:
          alguem da familia pedindo socorro e mais urgente que qualquer coisa
          desta tela. O push de SOS ja navega para ca, entao e aqui que o
          responsavel cai ao tocar na notificacao. */}
      {incomingSos.map((s) => (
        <Card key={s.id} className="mb-2 gap-3 border border-danger-500/60">
          <View className="flex-row items-center gap-2">
            <View className="h-2.5 w-2.5 rounded-full bg-danger-500" />
            <Text variant="title" color="danger">
              {s.triggeredByName
                ? t("sos.incomingTitleNamed", { name: s.triggeredByName })
                : t("sos.incomingTitle")}
            </Text>
          </View>
          <Text variant="caption" color="muted">
            {s.acknowledgedAt ? t("sos.incomingAcknowledged") : t("sos.incomingBody")}
          </Text>
          {s.acknowledgedAt ? null : (
            <Button
              label={t("sos.onMyWay")}
              variant="danger"
              icon="walk-outline"
              onPress={() =>
                acknowledge.mutate(s.id, { onError: () => Alert.alert(t("sos.title"), t("common.genericError")) })
              }
              loading={acknowledge.isPending}
            />
          )}
        </Card>
      ))}

      {/* Active SOS banner */}
      {active ? (
        <Card className="mb-2 gap-3 border border-danger-500/40">
          <View className="flex-row items-center gap-2">
            <View className="h-2.5 w-2.5 rounded-full bg-danger-500" />
            <Text variant="title" color="danger">
              {t("sos.activeTitle")}
            </Text>
          </View>
          <Text variant="caption" color="muted">
            {t("sos.activeBody")}
          </Text>
          <Button
            label={t("sos.cancelActive")}
            variant="danger"
            icon="close-circle-outline"
            onPress={handleCancel}
            loading={close.isPending}
          />
        </Card>
      ) : null}

      <View className="my-8 items-center">
        <HoldButton
          onActivate={handleActivate}
          activated={!!active}
          idleLabel={t("sos.holdButton")}
          holdingLabel={t("sos.holdingButton")}
          activatedLabel={t("sos.sentButton")}
          hint={t("sos.holdHint")}
          // Sem vibracao: o vibrador e audivel em superficie dura e num
          // sequestro qualquer ruido denuncia. Ver handleActivate.
          silent
        />
      </View>

      {/* Antifurto — see docs/antifurto.md. Android now runs Fase 2 detection
          natively (AppBlockAntifurtoService); the Platform.OS check just
          skips the toggle on web, where there's no sensor/native path at
          all. */}
      {Platform.OS !== "web" ? (
        <>
          <Text variant="label" color="inverse" className="mb-2 mt-6 opacity-70">
            {t("antifurto.title")}
          </Text>
          <Card padded={false} className="px-4">
            <ListItem
              title={t("antifurto.armTitle")}
              subtitle={t("antifurto.armSubtitle")}
              icon="shield-half"
              iconTone="danger"
              trailing={<Toggle value={armed && hydrated} onValueChange={handleArmToggle} disabled={!hydrated} />}
            />
            <View className="h-px bg-border" />
            {/* Este toggle sempre foi da SIRENE DO ANTIFURTO, nunca do SOS --
                mas vivia sob o titulo "Configuracao de SOS", o que dava a
                entender que o SOS apita. Agora que o SOS e silencioso, deixa-lo
                la seria pior ainda. */}
            <ListItem
              title={t("sos.config.soundMode")}
              icon="volume-high"
              iconTone="warning"
              trailing={
                <Toggle
                  value={soundEnabled}
                  onValueChange={(next) => {
                    setSoundEnabled(next);
                    // Espelha para o nativo: sem isto uma deteccao do
                    // AppBlockAntifurtoService (sem JS envolvido) tocaria a
                    // sirene mesmo com este toggle desligado.
                    if (Platform.OS === "android") AppBlock.setAntifurtoSoundEnabled(next);
                  }}
                />
              }
            />
          </Card>

          {/* Armed but the screen lock can't fire: without the accessibility
              service the alarm still screams + SOS, but the thief keeps an
              unlocked phone. Persistent (not just the arm-time Alert) because
              users armed before the feature existed never saw that Alert. */}
          {armed && hydrated && Platform.OS === "android" && !lockReady ? (
            <Card
              onPress={() => AppBlock.openAccessibilitySettings()}
              className="mt-2 flex-row items-center gap-3 border border-warning/40"
            >
              <View className="h-12 w-12 items-center justify-center rounded-2xl bg-warning/15">
                <Ionicons name="lock-open" size={24} color={colors.warning[500]} />
              </View>
              <View className="flex-1">
                <Text variant="title">{t("antifurto.lockDisabledTitle")}</Text>
                <Text variant="caption" color="muted">
                  {t("antifurto.lockDisabledBody")}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors["ink-subtle"]} />
            </Card>
          ) : null}
        </>
      ) : null}

      <AntifurtoAlarmOverlay
        visible={alarmActive}
        soundEnabled={soundEnabled}
        onDismiss={handleAlarmDismiss}
        onTriggerSos={alarmShouldFireSos ? fireSos : undefined}
        // Lock only on the theft path — never lock the owner out right after
        // they manually held the SOS button.
        lockOnActivate={alarmShouldFireSos}
        // Presente so quando o wardyou://antifurto-triggered abriu esta tela:
        // o nativo ja travou a tela e ja armou a sirene antes deste
        // componente sequer montar (ver app/antifurto-triggered.tsx) — o
        // overlay so deve mostrar a contagem e disparar o SOS, nunca travar/
        // armar de novo.
        nativeArmedAtMs={alarmNativeArmedAt}
      />
    </ScreenContainer>
  );
}
