import { View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { useEmergency } from "@/features/sos/useEmergency";
import { Ionicons } from "@expo/vector-icons";
import { ScreenContainer, Card, Text, Button, Logo } from "@/components/ui";
import { colors } from "@/theme";
import { useSession } from "@/stores/session";
import { useConsentGates } from "@/stores/consentGates";

function list(value: unknown): string[] {
  return Array.isArray(value) ? (value as string[]) : [];
}

function Section({
  icon,
  tint,
  title,
  items,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
  title: string;
  items: string[];
}) {
  return (
    <Card className="mt-3 gap-2">
      <View className="flex-row items-center gap-2">
        <Ionicons name={icon} size={22} color={tint} />
        {/* flex-1: sem ele o titulo longo ("O que seu responsavel NAO consegue
            ver") estourava a borda direita do card no Redmi (2026-12-20). */}
        <Text variant="title" className="flex-1">
          {title}
        </Text>
      </View>
      {items.map((item) => (
        <View key={item} className="flex-row gap-2">
          <Text variant="body" color="muted">
            {"•"}
          </Text>
          <Text variant="body" className="flex-1">
            {item}
          </Text>
        </View>
      ))}
    </Card>
  );
}

/**
 * E8 / ECA Digital art. 17 e 19 / LGPD art. 14 par. 6 -- aviso a crianca, em
 * linguagem de crianca, do que o responsavel ve e do que o app faz no celular.
 * Texto vem de docs/legal/aviso-crianca.md (em revisao juridica).
 *
 * Aparece sozinho no primeiro uso do perfil crianca (ver useConsentGateTarget)
 * e fica acessivel depois a partir da home da crianca e de "Consentimentos".
 */
export default function ChildNoticeScreen() {
  const { t } = useTranslation();
  const emergency = useEmergency();
  const userId = useSession((s) => s.session?.userId);

  async function onUnderstood() {
    if (userId) await useConsentGates.getState().patch(userId, { childNoticeSeen: true });
    if (router.canGoBack()) router.back();
    else router.dismissTo("/(tabs)");
  }

  return (
    <ScreenContainer>
      <View className="items-center gap-3 pt-6">
        <Logo size={52} />
        <Text variant="h1" className="text-center">
          {t("childNotice.title")}
        </Text>
        <Text variant="body" color="muted" className="text-center">
          {t("childNotice.intro")}
        </Text>
      </View>

      <Section
        icon="eye"
        tint={colors.brand[500]}
        title={t("childNotice.seeTitle")}
        items={list(t("childNotice.see", { returnObjects: true }))}
      />
      <Section
        icon="eye-off"
        tint={colors.safe[600]}
        title={t("childNotice.noSeeTitle")}
        items={list(t("childNotice.noSee", { returnObjects: true }))}
      />
      <Section
        icon="phone-portrait"
        tint={colors.brand[500]}
        title={t("childNotice.doTitle")}
        items={list(t("childNotice.do", { returnObjects: true }))}
      />

      <Card className="mt-3 gap-2">
        <View className="flex-row items-center gap-2">
          <Ionicons name="alert-circle" size={22} color={colors.danger[500]} />
          <Text variant="title" className="flex-1">
            {t("childNotice.sosTitle")}
          </Text>
        </View>
        <Text variant="body">{t("childNotice.sosBody")}</Text>
        <Text variant="body-strong">{t("childNotice.sosWarning", { emergency: emergency.text })}</Text>
      </Card>

      <Section
        icon="heart"
        tint={colors.safe[600]}
        title={t("childNotice.rightsTitle")}
        items={list(t("childNotice.rights", { returnObjects: true }))}
      />

      <Text variant="caption" color="muted" className="mt-3 text-center">
        {t("childNotice.contact")}
      </Text>

      <Button label={t("childNotice.understood")} size="lg" onPress={onUnderstood} className="mt-4" />
    </ScreenContainer>
  );
}
