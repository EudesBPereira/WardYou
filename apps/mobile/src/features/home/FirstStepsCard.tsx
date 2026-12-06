import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Text } from "@/components/ui";
import { colors } from "@/theme";
import { storage } from "@/lib/storage";
import type { FirstStepKey, FirstStepsState } from "./firstSteps";

const ICONS: Record<FirstStepKey, keyof typeof Ionicons.glyphMap> = {
  createFamily: "people",
  addMember: "person-add",
  setupPhone: "phone-portrait",
};

const ROUTES: Record<FirstStepKey, string> = {
  createFamily: "/family?create=1",
  addMember: "/family?invite=1",
  setupPhone: "/parental",
};

/**
 * "Primeiros passos" do responsavel: criar a familia -> adicionar quem -> configurar
 * o celular. Some quando todos os passos estao feitos, ou quando o responsavel
 * dispensa (adulto sem crianca nunca completaria o 3o passo).
 */
export function FirstStepsCard({ state, userId }: { state: FirstStepsState; userId: string | null }) {
  const { t } = useTranslation();
  const key = userId ? `wardyou_first_steps_dismissed_${userId}` : null;
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    if (!key) {
      setDismissed(false);
      return;
    }
    let cancelled = false;
    storage
      .getItem(key)
      .then((v) => !cancelled && setDismissed(v === "1"))
      .catch(() => !cancelled && setDismissed(false));
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (state.complete || dismissed !== false) return null;

  const doneCount = state.steps.filter((s) => s.done).length;

  function dismiss() {
    setDismissed(true);
    if (key) void storage.setItem(key, "1");
  }

  return (
    <Card className="mt-2 gap-3 border border-brand-500/30">
      <View className="flex-row items-center gap-2">
        <Ionicons name="rocket-outline" size={20} color={colors.brand[500]} />
        <Text variant="title" className="flex-1">
          {t("home.firstSteps.title")}
        </Text>
        <Text variant="caption" color="muted">
          {t("home.firstSteps.progress", { done: doneCount, total: state.steps.length })}
        </Text>
      </View>

      {state.steps.map((s) => {
        const isNext = state.next === s.key;
        return (
          <View key={s.key} className="gap-2">
            <View className="flex-row items-center gap-3">
              <View
                className={`h-9 w-9 items-center justify-center rounded-full ${s.done ? "bg-safe-50" : isNext ? "bg-brand-50" : "bg-surface-alt"}`}
              >
                <Ionicons
                  name={s.done ? "checkmark" : ICONS[s.key]}
                  size={18}
                  color={s.done ? colors.safe[600] : isNext ? colors.brand[500] : colors["ink-subtle"]}
                />
              </View>
              <View className="flex-1">
                <Text variant="body-strong" color={s.done ? "muted" : "default"}>
                  {t(`home.firstSteps.${s.key}.title`)}
                </Text>
                {isNext ? (
                  <Text variant="caption" color="muted">
                    {t(`home.firstSteps.${s.key}.body`)}
                  </Text>
                ) : null}
              </View>
            </View>
            {isNext ? (
              <Button
                label={t(`home.firstSteps.${s.key}.action`)}
                size="md"
                icon={ICONS[s.key]}
                onPress={() => router.navigate(ROUTES[s.key] as never)}
              />
            ) : null}
          </View>
        );
      })}

      <Pressable onPress={dismiss} hitSlop={8} className="min-h-[44px] items-center justify-center active:opacity-70">
        <Text variant="caption" color="muted">
          {t("home.firstSteps.dismiss")}
        </Text>
      </Pressable>
    </Card>
  );
}
