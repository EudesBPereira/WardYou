import { useEffect, useState } from "react";
import { View, TextInput, Platform } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ScreenContainer, ScreenHeader, Card, Text, Button, formatTime } from "@/components/ui";
import { colors } from "@/theme";
import { useSession } from "@/stores/session";
import { normalizeOfflineCode } from "@/features/parental/offlineCode";
import { offlineReleaseUntil, redeemOfflineCode, type RedeemResult } from "@/features/parental/offlineUnlock";

function hhmm(ms: number) {
  const d = new Date(ms);
  return formatTime(d.getHours(), d.getMinutes());
}

/**
 * Child side of the offline release: the child types the code a guardian read
 * out (call, SMS, in person) and the phone frees itself for that long, checked
 * entirely on this phone. Website and adult-content filters stay on.
 */
export default function OfflineCodeEntryScreen() {
  const { t } = useTranslation();
  const userId = useSession((s) => s.session?.userId);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RedeemResult | null>(null);
  const [activeUntil, setActiveUntil] = useState(0);

  useEffect(() => {
    if (Platform.OS === "android") setActiveUntil(offlineReleaseUntil());
  }, [result]);

  async function submit() {
    if (!userId || busy) return;
    setBusy(true);
    try {
      const r = await redeemOfflineCode(userId, code);
      setResult(r);
      if (r.status !== "locked") setCode("");
    } finally {
      setBusy(false);
    }
  }

  const ready = normalizeOfflineCode(code).length === 8;

  function message(r: RedeemResult): { text: string; good: boolean } {
    switch (r.status) {
      case "released":
        return { text: t("offlineCode.released", { minutes: r.minutes, time: hhmm(r.untilMs) }), good: true };
      case "invalid":
        return { text: t("offlineCode.invalid", { count: r.triesLeft }), good: false };
      case "locked":
        return { text: t("offlineCode.locked", { time: hhmm(r.untilMs) }), good: false };
      case "used":
        return { text: t("offlineCode.used"), good: false };
      case "nokey":
        return { text: t("offlineCode.noKey"), good: false };
      default:
        return { text: t("offlineCode.failed"), good: false };
    }
  }

  const msg = result ? message(result) : null;

  return (
    <ScreenContainer>
      <ScreenHeader title={t("offlineCode.title")} subtitle={t("offlineCode.subtitle")} onBack={() => router.back()} />

      {activeUntil > 0 ? (
        <Card className="mt-2 flex-row items-center gap-3 border border-safe-500/30 bg-safe-50">
          <Ionicons name="lock-open" size={22} color={colors.safe[700]} />
          <Text variant="body-strong" className="flex-1 text-safe-700">
            {t("offlineCode.activeUntil", { time: hhmm(activeUntil) })}
          </Text>
        </Card>
      ) : null}

      <Card className="mt-4 gap-4">
        <Text variant="body">{t("offlineCode.ask")}</Text>
        <TextInput
          value={code}
          onChangeText={(v) => setCode(normalizeOfflineCode(v).slice(0, 8))}
          keyboardType="number-pad"
          maxLength={8}
          placeholder="00000000"
          placeholderTextColor={colors["ink-subtle"]}
          accessibilityLabel={t("offlineCode.inputLabel")}
          className="rounded-2xl border border-border bg-surface-alt px-4 py-4 text-center font-display-bold text-3xl text-ink"
          style={{ letterSpacing: 6 }}
          onSubmitEditing={() => ready && submit()}
        />
        <Button label={t("offlineCode.submit")} onPress={submit} disabled={!ready || busy} loading={busy} />
        {msg ? (
          <View className="flex-row items-start gap-2">
            <Ionicons
              name={msg.good ? "checkmark-circle" : "alert-circle"}
              size={18}
              color={msg.good ? colors.safe[700] : colors.danger[600]}
            />
            <Text variant="caption" color={msg.good ? "safe" : "danger"} className="flex-1">
              {msg.text}
            </Text>
          </View>
        ) : null}
      </Card>

      <Text variant="caption" color="muted" className="mt-4 text-center">
        {t("offlineCode.note")}
      </Text>
    </ScreenContainer>
  );
}
