import { ActivityIndicator, View } from "react-native";
import { useTranslation } from "react-i18next";
import { colors } from "@/theme";
import { Button, Text } from "@/components/ui";

/**
 * What a screen shows while it has no data. Loading spins; a FAILED load says so
 * and offers another try -- `isLoading || !data` alone spun forever on any error
 * (Schedules opened from a link, 2026-12-26).
 */
export function LoadingState({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const { t } = useTranslation();
  if (!failed) return <ActivityIndicator className="mt-10" color={colors.brand[500]} />;
  return (
    <View className="mt-10 items-center gap-4 px-4">
      <Text variant="body" color="muted" className="text-center">
        {t("common.loadError")}
      </Text>
      <Button label={t("common.retry")} variant="secondary" fullWidth={false} onPress={onRetry} />
    </View>
  );
}
