import { usesHour12 } from "@/lib/deviceRegion";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { useTranslation } from "react-i18next";
import { dateLocale } from "@/lib/dateLocale";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Text } from "@/components/ui";
import { colors } from "@/theme";
import { ApiError } from "@/services/api/client";
import { useGrantFamilyConsent } from "@/features/consent/queries";
import { useLastRing, useRingMember, type LastRingDto } from "./queries";

/**
 * "Tocar o celular" no detalhe do membro (admin/responsavel): confirma, pede o
 * toque, e acompanha o RESULTADO dado pelo proprio aparelho -- enviando ->
 * tocou / silencio total / falhou / sem resposta -- com o cooldown de 60 s do
 * servidor contando na tela. Ver apps/api/src/services/ringService.ts.
 */
export function RingMemberCard({
  familyId,
  userId,
  name,
  isChild,
}: {
  familyId: string;
  userId: string;
  name: string;
  isChild: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { data: last, dataUpdatedAt } = useLastRing(familyId, userId, true);
  const ring = useRingMember(familyId, userId);
  const grant = useGrantFamilyConsent(familyId);
  const [errorText, setErrorText] = useState<string | null>(null);
  // Cooldown restante, contado localmente a partir do que o servidor disse.
  const [now, setNow] = useState(() => Date.now());
  const cooldownEndsAt = last && last.retryAfterSeconds > 0 ? dataUpdatedAt + last.retryAfterSeconds * 1000 : 0;
  const cooldownLeft = Math.max(0, Math.ceil((cooldownEndsAt - now) / 1000));
  const pending = last?.status === "pending";

  useEffect(() => {
    if (cooldownEndsAt <= Date.now()) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [cooldownEndsAt]);

  function describeError(e: unknown): string {
    const code = e instanceof ApiError ? e.code : undefined;
    switch (code) {
      case "RING_COOLDOWN":
        return t("ringDevice.errCooldown");
      case "RING_LIMIT":
        return t("ringDevice.errLimit");
      case "RING_NO_DEVICE":
        return t("ringDevice.errNoDevice", { name });
      case "RING_PLATFORM_UNSUPPORTED":
        return t("ringDevice.errPlatform", { name });
      case "RING_CONSENT_REQUIRED":
        return t("ringDevice.errConsentAdult", { name });
      case "RING_PUSH_UNAVAILABLE":
      case "RING_PUSH_FAILED":
        return t("ringDevice.errSend");
      default:
        return t("common.genericError");
    }
  }

  async function doRing() {
    setErrorText(null);
    try {
      await ring.mutateAsync();
    } catch (e) {
      if (e instanceof ApiError && e.code === "RING_CONSENT_REQUIRED" && isChild) {
        // Crianca: o responsavel responde por ela (consentimento parental). Pede o
        // OK explicito, em vez de conceder em silencio.
        Alert.alert(t("ringDevice.consentTitle"), t("ringDevice.consentBody", { name }), [
          { text: t("common.cancel"), style: "cancel" },
          {
            text: t("ringDevice.consentConfirm"),
            onPress: () => {
              grant
                .mutateAsync({ userId, type: "DeviceStatus" })
                .then(() => doRing())
                .catch((err) =>
                  setErrorText(
                    err instanceof ApiError && err.code === "ADULT_OWN_CONSENT_REQUIRED"
                      ? t("ringDevice.errConsentAdult", { name })
                      : t("common.genericError"),
                  ),
                );
            },
          },
        ]);
        return;
      }
      setErrorText(describeError(e));
    }
  }

  function onPress() {
    Alert.alert(t("ringDevice.confirmTitle", { name }), t("ringDevice.confirmBody", { name }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("ringDevice.confirmAction"), onPress: () => void doRing() },
    ]);
  }

  const busy = ring.isPending || grant.isPending || pending;
  const label = ring.isPending || pending
    ? t("ringDevice.sending")
    : cooldownLeft > 0
      ? t("ringDevice.waitSeconds", { seconds: cooldownLeft })
      : t("ringDevice.button");

  const result = describeResult(last, name, i18n.language, t);

  return (
    <Card className="mt-6 gap-3">
      <View className="flex-row items-center gap-2">
        <Ionicons name="notifications" size={20} color={colors.brand[500]} />
        <Text variant="title">{t("ringDevice.title")}</Text>
      </View>
      <Text variant="caption" color="muted">
        {t("ringDevice.hint", { name })}
      </Text>
      <Button
        label={label}
        icon="notifications-outline"
        fullWidth
        disabled={busy || cooldownLeft > 0}
        loading={ring.isPending}
        onPress={onPress}
      />
      {pending && !ring.isPending ? (
        <View className="flex-row items-center gap-2">
          <ActivityIndicator size="small" color={colors.brand[500]} />
          <Text variant="caption" color="muted">
            {t("ringDevice.waitingDevice", { name })}
          </Text>
        </View>
      ) : null}
      {errorText ? (
        <Text variant="caption" style={{ color: colors.warning[700] }}>
          {errorText}
        </Text>
      ) : result ? (
        <View className="flex-row items-start gap-1.5">
          <Ionicons name={result.icon} size={16} color={result.color} style={{ marginTop: 1 }} />
          <Text variant="caption" style={{ color: result.color, flex: 1 }}>
            {result.text}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

type TFn = (key: string, opts?: Record<string, unknown>) => string;

function clock(iso: string, lang: string): string {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(dateLocale(lang), {
    ...(sameDay ? {} : { day: "2-digit", month: "2-digit" }),
    hour: "2-digit",
    minute: "2-digit",
    hour12: usesHour12(),
  });
}

function describeResult(
  last: LastRingDto | undefined,
  name: string,
  lang: string,
  t: TFn,
): { text: string; icon: "checkmark-circle" | "alert-circle" | "time-outline" | "volume-mute"; color: string } | null {
  if (!last?.status || last.status === "pending") return null;
  const when = clock(last.completedAt ?? last.requestedAt ?? new Date().toISOString(), lang);
  switch (last.status) {
    case "rang":
      return {
        text: last.dismissedAt
          ? t("ringDevice.resultAnswered", { name, time: clock(last.dismissedAt, lang) })
          : t("ringDevice.resultRang", { name, time: when }),
        icon: "checkmark-circle",
        color: colors.safe[600],
      };
    case "silenced":
      return { text: t("ringDevice.resultSilenced", { name, time: when }), icon: "volume-mute", color: colors.warning[700] };
    case "expired":
      return { text: t("ringDevice.resultExpired", { name }), icon: "time-outline", color: colors.warning[700] };
    case "failed":
      return { text: t("ringDevice.resultFailed", { name }), icon: "alert-circle", color: colors.warning[700] };
    case "no_response":
      return { text: t("ringDevice.resultNoResponse", { name }), icon: "time-outline", color: colors.warning[700] };
    default:
      return null;
  }
}
