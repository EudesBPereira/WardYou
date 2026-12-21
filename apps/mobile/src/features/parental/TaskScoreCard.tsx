import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Card, Text } from "@/components/ui";
import { colors } from "@/theme";
import type { TaskScoreDto } from "./queries";

/**
 * Placar das tarefas: "pontos" sao os minutos de tela de verdade que a crianca
 * ganhou (nada de moeda paralela). Mesmo componente na tela da crianca e no
 * painel do responsavel.
 */
export function TaskScoreCard({ score, className }: { score: TaskScoreDto; className?: string }) {
  const { t } = useTranslation();
  const tiles: { key: string; label: string; value: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: "today", label: t("taskScore.today"), value: t("taskScore.minutes", { n: score.todayMinutes }), icon: "today-outline" },
    { key: "week", label: t("taskScore.week"), value: t("taskScore.minutes", { n: score.weekMinutes }), icon: "calendar-outline" },
    {
      key: "streak",
      label: t("taskScore.streak"),
      value: t("taskScore.days", { count: score.streakDays }),
      icon: "flame",
    },
  ];
  return (
    <Card className={className}>
      <View className="flex-row gap-2">
        {tiles.map((tile) => (
          <View
            key={tile.key}
            accessible
            accessibilityLabel={`${tile.label}: ${tile.value}`}
            className="flex-1 items-center gap-1 rounded-2xl bg-surface-alt px-2 py-3"
          >
            <Ionicons
              name={tile.icon}
              size={20}
              color={tile.key === "streak" && score.streakDays > 0 ? colors.warning[500] : colors["ink-muted"]}
            />
            <Text variant="title">{tile.value}</Text>
            <Text variant="caption" color="muted" className="text-center">
              {tile.label}
            </Text>
          </View>
        ))}
      </View>
      {score.streakDays > 0 && !score.doneToday ? (
        <Text variant="caption" color="muted" className="mt-3 text-center">
          {t("taskScore.keepStreak")}
        </Text>
      ) : null}
    </Card>
  );
}
