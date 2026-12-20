import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Text } from "@/components/ui";
import { colors } from "@/theme";
import { storage } from "@/lib/storage";
import { shouldOfferGuardianInvite } from "./guardianInvite";

/**
 * "Convide o outro responsavel": cartao dispensavel da aba Familia. Leva ao fluxo
 * de convite EXISTENTE ja com o papel responsavel (guardian) escolhido.
 * A dispensa e lembrada por usuario em `wardyou_invite_guardian_dismissed_<id>`.
 */
export function InviteGuardianCard({
  userId,
  appProfile,
  activeRoles,
  loading,
  onInvite,
}: {
  userId: string | null;
  appProfile: string;
  activeRoles: readonly string[];
  loading?: boolean;
  onInvite: () => void;
}) {
  const { t } = useTranslation();
  const key = userId ? `wardyou_invite_guardian_dismissed_${userId}` : null;
  // null = ainda lendo o storage (nao pisca o cartao antes de saber).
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

  if (dismissed === null || !shouldOfferGuardianInvite({ appProfile, activeRoles, dismissed })) return null;

  function dismiss() {
    setDismissed(true);
    if (key) void storage.setItem(key, "1");
  }

  return (
    <Card className="mt-3 gap-3 border border-brand-500/30">
      <View className="flex-row items-center gap-3">
        <View className="h-11 w-11 items-center justify-center rounded-2xl bg-brand-50">
          <Ionicons name="shield-checkmark" size={22} color={colors.brand[500]} />
        </View>
        <View className="flex-1">
          <Text variant="title">{t("family.inviteGuardian.title")}</Text>
          <Text variant="caption" color="muted">
            {t("family.inviteGuardian.body")}
          </Text>
        </View>
      </View>
      <Button
        label={t("family.inviteGuardian.action")}
        icon="person-add"
        size="md"
        loading={loading}
        onPress={() => {
          // Ao tocar, nao insiste mais: quem entrar vira o 2o responsavel e o
          // cartao some sozinho; quem desistir ainda tem o cartao de convite.
          dismiss();
          onInvite();
        }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("family.inviteGuardian.dismissA11y")}
        onPress={dismiss}
        hitSlop={8}
        className="min-h-[44px] items-center justify-center active:opacity-70"
      >
        <Text variant="caption" color="muted">
          {t("family.inviteGuardian.dismiss")}
        </Text>
      </Pressable>
    </Card>
  );
}
