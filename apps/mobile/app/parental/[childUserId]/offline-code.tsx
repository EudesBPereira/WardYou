import { useEffect, useState } from "react";
import { View, ActivityIndicator, Pressable } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ScreenContainer, ScreenHeader, Card, Text, Button } from "@/components/ui";
import { colors } from "@/theme";
import { RequireCapability } from "@/components/RequireCapability";
import { capabilities } from "@/lib/platformCapabilities";
import { OFFLINE_DURATIONS, type OfflineDuration } from "@/features/parental/offlineCode";
import { codeForChild, hasOfflineKey, refreshOfflineKey } from "@/features/parental/offlineUnlock";

/**
 * Guardian side of the offline release: shows a one-time code that the child
 * types on their phone to free it for a while, with no internet on either side.
 * The code is computed here from the cached per-child key, so it also works
 * with this phone offline, once the key was fetched while online.
 */
function OfflineCodeScreenImpl() {
  const { t } = useTranslation();
  const { childUserId } = useLocalSearchParams<{ childUserId: string }>();
  const cid = childUserId as string;
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [minutes, setMinutes] = useState<OfflineDuration | null>(null);
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // The cached key first: offline, the refresh below can hang on the
      // network for a long time, and this screen exists for exactly that case.
      const cached = await hasOfflineKey(cid);
      if (cached && !cancelled) setHasKey(true);
      await refreshOfflineKey(cid);
      if (!cached && !cancelled) setHasKey(await hasOfflineKey(cid));
    })();
    return () => {
      cancelled = true;
    };
  }, [cid]);

  async function generate(min: OfflineDuration) {
    setMinutes(min);
    setCode(await codeForChild(cid, min));
  }

  return (
    <ScreenContainer>
      <ScreenHeader title={t("parental.offlineCode.title")} subtitle={t("parental.offlineCode.subtitle")} onBack={() => router.back()} />

      {hasKey === null ? (
        <ActivityIndicator className="mt-10" color={colors.brand[500]} />
      ) : !hasKey ? (
        <Card className="mt-2 gap-2">
          <Ionicons name="cloud-offline" size={22} color={colors.warning[700]} />
          <Text variant="body">{t("parental.offlineCode.noKey")}</Text>
        </Card>
      ) : (
        <>
          <Text variant="label" color="muted" className="mb-2 mt-2">
            {t("parental.offlineCode.howLong")}
          </Text>
          <View className="flex-row gap-3">
            {OFFLINE_DURATIONS.map((min) => {
              const selected = min === minutes;
              return (
                <Pressable
                  key={min}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => generate(min)}
                  className={`flex-1 items-center rounded-2xl py-4 active:opacity-70 ${selected ? "bg-brand-500" : "bg-brand-50"}`}
                >
                  <Text variant="h2" color={selected ? "inverse" : "brand"}>
                    {min}
                  </Text>
                  <Text variant="caption" color={selected ? "inverse" : "muted"}>
                    min
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {code ? (
            <Card className="mt-6 items-center gap-3">
              <Text variant="caption" color="muted">
                {t("parental.offlineCode.codeLabel", { minutes })}
              </Text>
              <Text variant="display" selectable accessibilityLabel={code.split("").join(" ")} style={{ letterSpacing: 2 }}>
                {`${code.slice(0, 4)} ${code.slice(4)}`}
              </Text>
              <Text variant="caption" color="muted" className="text-center">
                {t("parental.offlineCode.validity")}
              </Text>
              <Button label={t("parental.offlineCode.newCode")} variant="ghost" onPress={() => minutes && generate(minutes)} />
            </Card>
          ) : null}

          <Card className="mt-6 gap-2">
            <Text variant="body-strong">{t("parental.offlineCode.howTitle")}</Text>
            <Text variant="caption" color="muted">
              {t("parental.offlineCode.howBody")}
            </Text>
          </Card>
        </>
      )}
    </ScreenContainer>
  );
}

/** Rota so existe onde ha enforcement (nao no iPhone) -- ver lib/platformCapabilities.ts. */
export default function OfflineCodeScreen() {
  return (
    <RequireCapability enabled={capabilities.guardianEnforcementControls} redirectTo="/parental">
      <OfflineCodeScreenImpl />
    </RequireCapability>
  );
}
