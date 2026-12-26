import { LoadingState } from "@/components/LoadingState";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ScreenContainer, ScreenHeader, Card, Text } from "@/components/ui";
import { useEmptyText } from "@/components/useEmptyText";
import { colors } from "@/theme";
import i18n from "@/i18n";
import { dateLocale } from "@/lib/dateLocale";
import { useUsageOverview } from "@/features/parental/queries";
import { RequireCapability } from "@/components/RequireCapability";
import { capabilities } from "@/lib/platformCapabilities";

function fmt(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** "2026-12-15" -> "ter., 15" no idioma do app. Monta a data LOCAL: `new Date(iso)` seria meia-noite UTC, o dia anterior aqui. */
function dayLabel(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(dateLocale(i18n.language), { weekday: "short", day: "2-digit" });
}

function UsageScreenImpl() {
  const { t } = useTranslation();
  const emptyText = useEmptyText();
  const { childUserId } = useLocalSearchParams<{ childUserId: string }>();
  const { data, isLoading, refetch } = useUsageOverview(childUserId, 7);

  const maxDay = data ? Math.max(1, ...data.days.map((d) => d.totalMinutes)) : 1;

  return (
    <ScreenContainer>
      <ScreenHeader title={t("parental.menu.usage")} subtitle={t("parental.usage.subtitle")} onBack={() => router.back()} />

      {!data ? (
        <LoadingState failed={!isLoading} onRetry={() => void refetch()} />
      ) : (
        <>
          <View className="mt-2 flex-row gap-3">
            <Card className="flex-1 items-center gap-1">
              <Text variant="caption" color="muted">
                {t("parental.usage.today")}
              </Text>
              <Text variant="h2">{fmt(data.todayMinutes)}</Text>
            </Card>
            <Card className="flex-1 items-center gap-1">
              <Text variant="caption" color="muted">
                {t("parental.usage.average")}
              </Text>
              <Text variant="h2">{fmt(data.dailyAverageMinutes)}</Text>
            </Card>
          </View>

          {/* 7-day bars */}
          <Text variant="label" color="muted" className="mb-2 mt-6">
            {t("parental.usage.last7")}
          </Text>
          <Card className="gap-2">
            {data.days.map((d) => (
              <View key={d.date} className="flex-row items-center gap-2">
                <Text variant="caption" color="muted" className="w-16" numberOfLines={1}>
                  {dayLabel(d.date)}
                </Text>
                <View className="h-3 flex-1 overflow-hidden rounded-full bg-surface-alt">
                  <View
                    className="h-3 rounded-full bg-brand-500"
                    style={{ width: `${Math.round((d.totalMinutes / maxDay) * 100)}%` }}
                  />
                </View>
                <Text variant="caption" color="muted" className="w-12 text-right">
                  {fmt(d.totalMinutes)}
                </Text>
              </View>
            ))}
          </Card>

          {/* Top apps */}
          <Text variant="label" color="muted" className="mb-2 mt-6">
            {t("parental.usage.topApps")}
          </Text>
          {data.topApps.length === 0 ? (
            <Card className="items-center gap-2 py-8">
              <Ionicons name="stats-chart-outline" size={26} color={colors["ink-subtle"]} />
              <Text variant="body" color="muted">
                {emptyText("parental.usage.empty")}
              </Text>
            </Card>
          ) : (
            <Card padded={false} className="px-4">
              {data.topApps.map((a, i) => (
                <View key={a.appPackageName} className="flex-row items-center justify-between py-3">
                  {i > 0 ? null : null}
                  <Text variant="body" numberOfLines={1} className="flex-1 pr-3">
                    {a.appDisplayName}
                  </Text>
                  <Text variant="mono" color="subtle">
                    {fmt(a.totalMinutes)}
                  </Text>
                </View>
              ))}
            </Card>
          )}
        </>
      )}
    </ScreenContainer>
  );
}

/** Rota so existe onde ha enforcement (nao no iPhone) -- ver lib/platformCapabilities.ts. */
export default function UsageScreen() {
  return (
    <RequireCapability enabled={capabilities.guardianEnforcementControls} redirectTo="/parental">
      <UsageScreenImpl />
    </RequireCapability>
  );
}
