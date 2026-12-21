import { View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Card, Text } from "@/components/ui";
import { colors } from "@/theme";
import { useAgoLabel } from "@/lib/useAgoLabel";
import type { HomeStatus } from "./homeStatus";

/**
 * Hero da home do responsavel: o PIOR estado real da familia (ver
 * homeStatus.ts). Nunca diz "Todos seguros" -- o app nao sabe disso; no
 * melhor caso diz "Todos com sinal".
 */
export function FamilyStatusHero({ status }: { status: HomeStatus }) {
  const { t } = useTranslation();
  const ago = useAgoLabel();
  const name = status.name ?? t("home.hero.someone");

  let title: string;
  let subtitle: string | null = null;
  let icon: keyof typeof Ionicons.glyphMap = "shield-checkmark";
  let onPress: (() => void) | undefined;

  switch (status.kind) {
    case "sos": {
      const when = ago(status.triggeredAt);
      title = status.name ? t("home.hero.sosNamed", { name }) : t("home.hero.sos");
      subtitle = status.acknowledged
        ? t("home.hero.sosAcked")
        : [when, t("home.hero.sosTap")].filter(Boolean).join(" · ");
      icon = "alert-circle";
      onPress = () => router.navigate("/sos" as never);
      break;
    }
    case "childProtectionOff":
      title = t("home.hero.protectionOff", { name });
      subtitle = t("home.hero.protectionOffBody");
      icon = "shield-outline";
      onPress = () => router.navigate("/parental" as never);
      break;
    case "childProtectionPartial":
      title = t("home.hero.protectionPartial", { name });
      subtitle = t("home.hero.protectionPartialBody");
      icon = "shield-half";
      onPress = () => router.navigate("/parental" as never);
      break;
    case "childNotSetUp":
      title = t("home.hero.notSetUp", { name });
      subtitle = t("home.hero.notSetUpBody");
      icon = "phone-portrait-outline";
      onPress = () => router.navigate("/parental" as never);
      break;
    case "noSignal":
      title = t("home.hero.noSignal", { name });
      subtitle = t("home.hero.noSignalBody");
      icon = "cloud-offline-outline";
      onPress = () => router.navigate("/family" as never);
      break;
    case "noFamily":
      title = t("home.hero.noFamily");
      subtitle = t("home.hero.noFamilyBody");
      icon = "people-outline";
      onPress = () => router.navigate("/family" as never);
      break;
    case "alone":
      title = t("home.hero.alone");
      subtitle = t("home.hero.aloneBody");
      icon = "person-add-outline";
      onPress = () => router.navigate("/family" as never);
      break;
    case "nobodySharing":
      title = t("home.hero.nobodySharing");
      subtitle = t("home.hero.nobodySharingBody");
      icon = "location-outline";
      break;
    default:
      // "Everyone has a signal" only when it is everyone.
      title = status.sharing < status.total
        ? t("home.hero.okSome", { sharing: status.sharing, total: status.total })
        : t("home.hero.ok");
      subtitle = status.sharing < status.total
        ? t("home.hero.okSomeBody")
        : t("home.hero.okBody", { sharing: status.sharing, total: status.total });
      icon = "shield-checkmark";
  }

  const danger = status.tone === "danger";
  const warning = status.tone === "warning";
  const ok = status.tone === "ok";
  const onBrand = ok;
  const iconBgClass = danger ? "bg-danger-50" : warning ? "bg-warning/15" : onBrand ? "bg-white/15" : "bg-surface-alt";
  const iconColor = danger
    ? colors.danger[500]
    : warning
      ? colors.warning[500]
      : onBrand
        ? "#FFFFFF"
        : colors["ink-subtle"];

  return (
    <Card
      tone={onBrand ? "brand" : "surface"}
      onPress={onPress}
      className={`mt-2 gap-3 ${danger ? "border-2 border-danger-500" : warning ? "border border-warning/50" : ""}`}
    >
      <View className="flex-row items-center gap-3">
        <View className={`h-12 w-12 items-center justify-center rounded-2xl ${iconBgClass}`}>
          <Ionicons name={icon} size={26} color={iconColor} />
        </View>
        <View className="flex-1">
          <Text variant="title" color={onBrand ? "inverse" : danger ? "danger" : "default"}>
            {title}
          </Text>
          {subtitle ? (
            <Text variant="caption" color={onBrand ? "inverse" : "muted"} className={onBrand ? "opacity-90" : ""}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {onPress ? <Ionicons name="chevron-forward" size={20} color={onBrand ? "#FFFFFF" : colors["ink-subtle"]} /> : null}
      </View>
    </Card>
  );
}
