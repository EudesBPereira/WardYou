import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Card, Text } from "@/components/ui";
import { colors } from "@/theme";

/**
 * Aviso HONESTO ao responsavel: o celular desta crianca e um iPhone, onde o
 * WardYou ainda nao bloqueia apps nem limita tempo de tela. Sem ele o pai
 * leria "Protecao ativa"/"Sem protecao" (leituras do heartbeat do Android) e
 * concluiria que ha controle onde nao ha. Ver childPlatforms.ts.
 */
export function IosChildNotice({ name, className }: { name: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <Card
      accessible
      accessibilityRole="summary"
      className={`flex-row items-start gap-3 border border-warning/40 ${className ?? ""}`}
    >
      <Ionicons name="phone-portrait" size={22} color={colors.warning[700]} />
      <View className="flex-1">
        <Text variant="title">{t("iosLimits.childNoticeTitle", { name })}</Text>
        <Text variant="caption" color="muted" className="mt-0.5">
          {t("iosLimits.childNoticeBody")}
        </Text>
      </View>
    </Card>
  );
}

/** Aviso no iPhone do RESPONSAVEL: os controles de uso (limite, bloqueio de
 *  apps/sites) nao aparecem nesta plataforma na 1a versao iOS. Evita uma tela
 *  que parece incompleta sem explicar o porque. */
export function IosGuardianNotice({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <Card className={`flex-row items-start gap-3 ${className ?? ""}`}>
      <Ionicons name="information-circle" size={22} color={colors.brand[500]} />
      <View className="flex-1">
        <Text variant="title">{t("iosLimits.guardianTitle")}</Text>
        <Text variant="caption" color="muted" className="mt-0.5">
          {t("iosLimits.guardianBody")}
        </Text>
      </View>
    </Card>
  );
}
