import { Modal, Platform, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Button, Text } from "@/components/ui";
import { colors } from "@/theme";
import * as AppBlock from "@modules/app-block";
import { useDisclosureStore } from "./disclosureStore";
import { SCREEN_SHAPE } from "./screenConfig";
import type { ScreenKind } from "./disclosureRules";

/**
 * Tela cheia unica de divulgacao em destaque (E2), de guia e de priming.
 * Montada UMA vez na raiz (app/_layout.tsx); quem precisa dela chama
 * `ensureDisclosure(kind)` / `showScreen(kind)` e espera a decisao.
 *
 * Regras que a Play cobra (02b-play-console-rascunhos.md §2) e este
 * componente cumpre:
 *  - e uma tela PROPRIA (Modal em tela cheia), nao um Alert que some ao tocar
 *    fora;
 *  - tem DOIS botoes explicitos, "Concordo e continuar" e "Agora não";
 *  - o botao Voltar do Android, e qualquer outra saida, conta como "Agora não":
 *    NUNCA como aceite;
 *  - o botao "Agora não" existe SEMPRE e nunca fica desabilitado -- recusar
 *    nao pode trancar o dono para fora do app.
 */
export function DisclosureHost() {
  const current = useDisclosureStore((s) => s.current);
  const settle = useDisclosureStore((s) => s.settle);

  return (
    <Modal
      visible={current !== null}
      animationType="slide"
      onRequestClose={() => settle(false)}
      statusBarTranslucent
    >
      {current ? <ScreenBody kind={current.kind} onAgree={() => settle(true)} onDecline={() => settle(false)} /> : null}
    </Modal>
  );
}

function ScreenBody({
  kind,
  onAgree,
  onDecline,
}: {
  kind: ScreenKind;
  onAgree: () => void;
  onDecline: () => void;
}) {
  const { t } = useTranslation();
  const shape = SCREEN_SHAPE[kind];
  const k = `disclosure.${kind}`;
  const isDisclosure = shape.primary === "agree";

  return (
    <SafeAreaView className="flex-1 bg-background" edges={["top", "bottom", "left", "right"]}>
      <ScrollView contentContainerClassName="px-5 pb-6 pt-6 gap-4">
        <View className="h-14 w-14 items-center justify-center rounded-2xl bg-brand-50">
          <Ionicons name={shape.icon} size={28} color={colors.brand[500]} />
        </View>

        <Text variant="h2" accessibilityRole="header">
          {t(`${k}.title`)}
        </Text>
        <Text variant="body">{t(`${k}.intro`)}</Text>

        {shape.bullets > 0 ? (
          <View className="gap-2">
            {t(`${k}.doesTitle`, { defaultValue: "" }) ? (
              <Text variant="body-strong">{t(`${k}.doesTitle`)}</Text>
            ) : null}
            {Array.from({ length: shape.bullets }, (_, i) => (
              <View key={i} className="flex-row gap-2">
                <Text variant="body" color="brand">
                  •
                </Text>
                <Text variant="body" className="flex-1">
                  {t(`${k}.does${i + 1}`)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {shape.steps ? (
          <View className="gap-2">
            {Array.from({ length: shape.steps }, (_, i) => (
              <View key={i} className="flex-row gap-3">
                <View className="h-6 w-6 items-center justify-center rounded-full bg-brand-50">
                  <Text variant="label" color="brand">
                    {i + 1}
                  </Text>
                </View>
                <Text variant="body" className="flex-1">
                  {t(`${k}.step${i + 1}`)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {shape.hasExample ? (
          <View className="flex-row items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3">
            <View className="h-10 w-10 items-center justify-center rounded-xl bg-danger-50">
              <Ionicons name="warning" size={20} color={colors.danger[500]} />
            </View>
            <View className="flex-1">
              <Text variant="body-strong">{t(`${k}.exampleTitle`)}</Text>
              <Text variant="caption" color="muted">
                {t(`${k}.exampleBody`)}
              </Text>
            </View>
          </View>
        ) : null}

        {shape.hasNot ? (
          <View className="gap-1 rounded-2xl bg-surface-alt px-4 py-3">
            <Text variant="body-strong">{t(`${k}.notTitle`)}</Text>
            <Text variant="body" color="muted">
              {t(`${k}.not`)}
            </Text>
          </View>
        ) : null}

        {shape.hasNote ? (
          <Text variant="caption" color="muted">
            {/* O texto de segundo plano diz "Permitir o tempo todo" e "notificacao visivel":
                coisas do Android. No iPhone e "Sempre" e o indicador azul. */}
            {t(kind === "backgroundLocation" && Platform.OS === "ios" ? `${k}.noteIos` : `${k}.note`)}
          </Text>
        ) : null}
      </ScrollView>

      <View className="gap-2 border-t border-border bg-background px-5 pb-4 pt-3">
        <Button
          label={isDisclosure ? t("disclosure.common.agree") : t(`${k}.cta`)}
          size="lg"
          onPress={onAgree}
        />
        {shape.hasOpenAppDetails ? (
          <Button
            label={t(`${k}.openAppDetails`)}
            variant="secondary"
            onPress={() => AppBlock.openAppSettings()}
          />
        ) : null}
        <Button label={t("disclosure.common.notNow")} variant="ghost" onPress={onDecline} />
      </View>
    </SafeAreaView>
  );
}
