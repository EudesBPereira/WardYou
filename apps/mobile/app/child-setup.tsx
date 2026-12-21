import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, ScreenContainer, Text } from "@/components/ui";
import { colors } from "@/theme";
import { storage } from "@/lib/storage";
import * as AppBlock from "@modules/app-block";
import { useSession } from "@/stores/session";
import { useMyProfile } from "@/features/profile/queries";
import { diagnosticar, type Diagnostico } from "@/features/protection/diagnostics";
import {
  requestAccessibility,
  requestLocationWithPriming,
  requestParentalDeviceAdmin,
  requestPushWithPriming,
  requestUsageAccess,
} from "@/features/disclosure/flows";
import { isDisclosureAccepted } from "@/features/disclosure/disclosureStore";
import { requestLocationAlways } from "@/services/location/locationService";
import {
  childSetupSeenKey,
  pendingSteps,
  previousSkipped,
  viewFor,
  type StepId,
} from "@/features/childSetup/setupRules";
import { SHIELD_SETUP_DONE_KEY } from "./protection-setup";
import { RequireCapability } from "@/components/RequireCapability";
import { capabilities } from "@/lib/platformCapabilities";

const STEP_ICON: Record<StepId, keyof typeof Ionicons.glyphMap> = {
  accessibility: "accessibility",
  usageAccess: "stats-chart",
  overlay: "albums",
  deviceAdmin: "lock-closed",
  battery: "battery-charging",
  exactAlarm: "alarm",
  hibernation: "moon",
  location: "location",
  push: "notifications",
  oemShield: "rocket-outline",
};

/** So estes tem texto de caminho por fabricante em `protection.issue.*.oemHint`. */
const STEP_HAS_OEM_HINT: ReadonlySet<StepId> = new Set<StepId>(["accessibility", "usageAccess", "battery"]);

/** Cadencia da re-medicao enquanto o assistente esta aberto. Curta de proposito:
 *  a pessoa volta dos Ajustes esperando ver o passo avancar sozinho. O AppState
 *  cobre o retorno de uma Activity; os pedidos que abrem so um dialogo (local,
 *  notificacao) nao mudam o AppState de forma confiavel. */
const REMEDICAO_MS = 2_000;

type Phase = "intro" | "run";

/**
 * Assistente sequencial do celular da CRIANCA (UX #5): uma permissao por tela,
 * na ordem em que mais derruba protecao, com "2 de 7", explicacao dirigida ao
 * ADULTO que esta configurando e deteccao automatica ao voltar dos Ajustes.
 *
 * `diagnosticar()` e a fonte da verdade -- este arquivo nao guarda "o passo X
 * esta feito": a cada medicao o que o sistema responde manda. Pular nunca perde
 * nada (a revisao lista o que ficou) e o cartao de protecao da home continua
 * existindo depois, com o botao de reabrir este assistente.
 */
function ChildSetupScreenImpl() {
  const { t } = useTranslation();
  const userId = useSession((s) => s.session?.userId);
  const { data: profile } = useMyProfile();
  const firstName = (profile?.fullName ?? "").trim().split(/\s+/)[0] ?? "";

  const [phase, setPhase] = useState<Phase>("intro");
  const [order, setOrder] = useState<StepId[] | null>(null);
  const [pending, setPending] = useState<StepId[]>([]);
  const [skipped, setSkipped] = useState<StepId[]>([]);
  const [manual, setManual] = useState<StepId | null>(null);
  const [diag, setDiag] = useState<Diagnostico | null>(null);
  const [offline, setOffline] = useState(false);
  const [justDone, setJustDone] = useState<StepId | null>(null);
  const prevPending = useRef<StepId[]>([]);

  // Marca "ja abri" assim que a tela aparece: o auto-abrir da home so acontece
  // uma vez; depois disso o caminho de volta e o botao do cartao de protecao.
  useEffect(() => {
    if (userId) void storage.setItem(childSetupSeenKey(userId), "1");
  }, [userId]);

  const medir = useCallback(async () => {
    try {
      const d = await diagnosticar({ modoCrianca: true });
      // Sem rede o diagnostico devolve SO "network": tratar isso como "nada
      // pendente" daria "Tudo pronto" a um aparelho que nem foi medido.
      if (d.nivel === "offline") {
        setOffline(true);
        return;
      }
      setOffline(false);
      setDiag(d);
      const ids: string[] = d.problemas.map((p) => p.id);
      // Acesso de uso ligado ANTES da divulgacao existir: o dado ja sai do
      // aparelho sem aceite -- o passo reaparece so para mostrar o texto.
      if (Platform.OS === "android" && AppBlock.hasUsageAccess() && !(await isDisclosureAccepted("usageAccess"))) {
        ids.push("usageAccess");
      }
      if (Platform.OS === "android" && AppBlock.isAggressiveOem()) {
        const done = (await storage.getItem(SHIELD_SETUP_DONE_KEY)) === "1";
        if (!done) ids.push("oemShield");
      }
      const next = pendingSteps(ids);
      setPending(next);
      // Lista fixada na primeira medicao: o "2 de 7" nao encolhe ao avancar.
      setOrder((cur) => cur ?? next);
    } catch {
      /* uma medicao que falhou nao muda o que a tela mostra */
    }
  }, []);

  useEffect(() => {
    void medir();
    const timer = setInterval(() => void medir(), REMEDICAO_MS);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void medir();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [medir]);

  // Aviso de "✓ pronto" quando um passo sai da lista de pendentes.
  useEffect(() => {
    const resolved = prevPending.current.find((s) => !pending.includes(s));
    prevPending.current = pending;
    if (!resolved) return;
    setJustDone(resolved);
    const timer = setTimeout(() => setJustDone(null), 2_500);
    return () => clearTimeout(timer);
  }, [pending]);

  const view = order ? viewFor(order, pending, skipped, manual) : null;

  function leave() {
    if (router.canGoBack()) router.back();
    else router.dismissTo("/(tabs)" as never);
  }

  function skip(step: StepId) {
    setSkipped((s) => (s.includes(step) ? s : [...s, step]));
    setManual(null);
  }

  async function act(step: StepId) {
    switch (step) {
      case "accessibility":
        await requestAccessibility({ restricted: diag?.problemas.some((p) => p.id === "accessibility") ?? true });
        break;
      case "usageAccess":
        await requestUsageAccess();
        break;
      case "overlay":
        AppBlock.requestOverlayPermission();
        break;
      case "deviceAdmin":
        await requestParentalDeviceAdmin();
        break;
      case "battery":
        AppBlock.requestIgnoreBatteryOptimizations();
        break;
      case "exactAlarm":
        AppBlock.requestScheduleExactAlarm();
        break;
      case "hibernation":
        AppBlock.openHibernationSettings();
        break;
      case "location": {
        // GPS do sistema desligado: nenhuma permissao adianta, liga-se la.
        if (diag?.problemas.some((p) => p.id === "locationServices")) {
          AppBlock.openLocationSettings();
          break;
        }
        // Primeiro plano (com priming); so entao o segundo plano, que tem a
        // propria divulgacao dentro de requestLocationAlways.
        if (await requestLocationWithPriming()) await requestLocationAlways();
        break;
      }
      case "push":
        await requestPushWithPriming();
        break;
      case "oemShield":
        router.push("/protection-setup");
        break;
    }
    void medir();
  }

  // --- Telas ---------------------------------------------------------------

  if (phase === "intro") {
    return (
      <ScreenContainer>
        <View className="mt-6 gap-4">
          <View className="h-16 w-16 items-center justify-center rounded-3xl bg-brand-50">
            <Ionicons name="shield-checkmark" size={32} color={colors.brand[500]} />
          </View>
          <Text variant="h1" accessibilityRole="header">
            {firstName ? t("childSetup.intro.title", { name: firstName }) : t("childSetup.intro.titleNoName")}
          </Text>
          <Text variant="body" color="muted">
            {t("childSetup.intro.body")}
          </Text>
          <Card tone="surface" className="gap-1">
            <Text variant="body-strong">{t("childSetup.intro.handTitle")}</Text>
            <Text variant="caption" color="muted">
              {t("childSetup.intro.handBody")}
            </Text>
          </Card>
        </View>
        <Button label={t("childSetup.intro.start")} size="lg" className="mt-8" onPress={() => setPhase("run")} />
        <Button label={t("childSetup.later")} variant="ghost" className="mt-2" onPress={leave} />
      </ScreenContainer>
    );
  }

  // Ainda medindo pela primeira vez.
  if (!view) {
    return (
      <ScreenContainer>
        <View className="mt-10 items-center gap-3">
          <Text variant="body" color="muted">
            {offline ? t("childSetup.offline") : t("childSetup.measuring")}
          </Text>
          <Button label={t("childSetup.later")} variant="ghost" onPress={leave} />
        </View>
      </ScreenContainer>
    );
  }

  const header = (
    <View className="gap-2 pt-2">
      {view.total > 0 ? (
        <>
          <Text variant="label" color="muted" accessibilityLiveRegion="polite">
            {view.phase === "step"
              ? t("childSetup.progress", { current: view.position, total: view.total })
              : t("childSetup.progressReview", { total: view.total })}
          </Text>
          <View
            className="flex-row gap-1"
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: view.total, now: view.total - pending.length }}
          >
            {order?.map((s) => (
              <View
                key={s}
                className={`h-1.5 flex-1 rounded-full ${
                  !pending.includes(s) ? "bg-safe-500" : s === view.step ? "bg-brand-500" : "bg-surface-alt"
                }`}
              />
            ))}
          </View>
        </>
      ) : null}
      {justDone ? (
        <View className="mt-1 flex-row items-center gap-2 rounded-2xl bg-safe-50 px-3 py-2">
          <Ionicons name="checkmark-circle" size={18} color={colors.safe[500]} />
          <Text variant="caption" color="safe" className="flex-1">
            {t("childSetup.stepDone", { title: t(`childSetup.step.${justDone}.title`) })}
          </Text>
        </View>
      ) : null}
      {offline ? (
        <Text variant="caption" color="muted">
          {t("childSetup.offline")}
        </Text>
      ) : null}
    </View>
  );

  if (view.phase === "done") {
    return (
      <ScreenContainer>
        {header}
        <View className="mt-8 items-center gap-4">
          <View className="h-20 w-20 items-center justify-center rounded-full bg-safe-50">
            <Ionicons name="shield-checkmark" size={40} color={colors.safe[500]} />
          </View>
          <Text variant="h1" className="text-center">
            {t("childSetup.done.title")}
          </Text>
          <Text variant="body" color="muted" className="text-center">
            {t("childSetup.done.body")}
          </Text>
        </View>
        <Button label={t("childSetup.done.finish")} size="lg" className="mt-8" onPress={leave} />
      </ScreenContainer>
    );
  }

  if (view.phase === "review") {
    return (
      <ScreenContainer>
        {header}
        <Text variant="h2" className="mt-6">
          {t("childSetup.review.title")}
        </Text>
        <Text variant="body" color="muted" className="mt-1">
          {t("childSetup.review.body", { count: view.skippedPending.length })}
        </Text>
        <View className="mt-4 gap-3">
          {view.skippedPending.map((s) => (
            <Card key={s} className="flex-row items-center gap-3">
              <View className="h-11 w-11 items-center justify-center rounded-2xl bg-warning-100">
                <Ionicons name={STEP_ICON[s]} size={22} color={colors.warning[500]} />
              </View>
              <Text variant="body-strong" className="flex-1">
                {t(`childSetup.step.${s}.title`)}
              </Text>
              <Button
                label={t("childSetup.review.fix")}
                size="sm"
                variant="secondary"
                fullWidth={false}
                onPress={() => setManual(s)}
              />
            </Card>
          ))}
        </View>
        <Button label={t("childSetup.review.finishAnyway")} variant="ghost" className="mt-6" onPress={leave} />
      </ScreenContainer>
    );
  }

  // phase === "step"
  const step = view.step as StepId;
  const back = previousSkipped(order ?? [], view.skippedPending, step);
  const showOemHint =
    Platform.OS === "android" && !!diag?.oemAgressiva && STEP_HAS_OEM_HINT.has(step);
  const oemHint = showOemHint ? t(`protection.issue.${step}.oemHint`, { defaultValue: "" }) : "";

  return (
    <ScreenContainer>
      {header}
      <View className="mt-6 gap-4">
        <View className="h-16 w-16 items-center justify-center rounded-3xl bg-brand-50">
          <Ionicons name={STEP_ICON[step]} size={32} color={colors.brand[500]} />
        </View>
        <Text variant="h2" accessibilityRole="header">
          {t(`childSetup.step.${step}.title`)}
        </Text>
        <Text variant="body">{t(`childSetup.step.${step}.why`)}</Text>
        <Card tone="surface" className="gap-1">
          <Text variant="label" color="muted">
            {t("childSetup.howLabel")}
          </Text>
          <Text variant="body">{t(`childSetup.step.${step}.how`)}</Text>
          {oemHint ? (
            <Text variant="caption" style={{ color: colors.brand[500] }}>
              {oemHint}
            </Text>
          ) : null}
        </Card>
      </View>

      <Button
        label={t(`childSetup.step.${step}.action`)}
        size="lg"
        className="mt-8"
        onPress={() => void act(step)}
      />
      <Button label={t("childSetup.skip")} variant="ghost" className="mt-2" onPress={() => skip(step)} />
      {back ? (
        <Button
          label={t("childSetup.back", { title: t(`childSetup.step.${back}.title`) })}
          variant="ghost"
          onPress={() => setManual(back)}
        />
      ) : null}
      <Button label={t("childSetup.later")} variant="ghost" onPress={leave} />
    </ScreenContainer>
  );
}

/** Rota so existe onde ha enforcement (nao no iPhone) -- ver lib/platformCapabilities.ts. */
export default function ChildSetupScreen() {
  return (
    <RequireCapability enabled={capabilities.childDeviceEnforcement} redirectTo="/">
      <ChildSetupScreenImpl />
    </RequireCapability>
  );
}
