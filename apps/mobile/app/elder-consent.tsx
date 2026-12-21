import { useState } from "react";
import { View, Alert, Platform } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ScreenContainer, Card, Text, Button, Toggle, Logo } from "@/components/ui";
import { colors } from "@/theme";
import { requestLocationAlwaysPermission } from "@/services/location/locationService";
import { useSetConsent } from "@/features/consent/queries";
import { useSession } from "@/stores/session";
import { useConsentGates } from "@/stores/consentGates";

/**
 * D6 / L6 -- consentimento do PROPRIO idoso, no aparelho dele.
 *
 * Quem cuida do idoso nao consente por ele: localizacao (LGPD art. 7 e 8) e
 * dados de saude (art. 11, I) exigem o consentimento do titular. Esta tela
 * aparece no primeiro uso do modo idoso (ver useConsentGateTarget) ate ele
 * DECIDIR.
 *
 * Recusar e uma resposta valida: nada nasce ligado, o botao nunca fica
 * desabilitado e a decisao pode ser mudada depois em "Consentimentos".
 * Sem o aceite de saude, o cuidador nao consegue cadastrar remedios
 * (a API responde ELDER_CONSENT_REQUIRED).
 */
export default function ElderConsentScreen() {
  const { t } = useTranslation();
  const userId = useSession((s) => s.session?.userId);
  const setConsent = useSetConsent();
  const [location, setLocation] = useState(false);
  const [health, setHealth] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onLocationToggle(next: boolean) {
    if (next && Platform.OS !== "web") {
      // Ligar localizacao tambem precisa da permissao do sistema "o tempo todo".
      const level = await requestLocationAlwaysPermission();
      if (level === "denied") {
        Alert.alert(t("consent.permission.deniedTitle"), t("consent.permission.deniedBody"));
        return;
      }
    }
    setLocation(next);
  }

  async function onConfirm() {
    if (busy) return;
    setBusy(true);
    try {
      if (location) await setConsent.mutateAsync({ type: "LocationSharing", active: true });
      if (health) await setConsent.mutateAsync({ type: "HealthData", active: true });
      // So marca "decidido" depois de gravar com sucesso; recusar (nada ligado)
      // tambem e uma decisao e fecha a tela.
      if (userId) await useConsentGates.getState().patch(userId, { elderDecided: true });
      router.dismissTo("/(tabs)");
    } catch {
      Alert.alert(t("elderConsent.title"), t("common.genericError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScreenContainer>
      <View className="items-center gap-3 pt-6">
        <Logo size={52} />
        <Text variant="h1" className="text-center">
          {t("elderConsent.title")}
        </Text>
        <Text variant="body" color="muted" className="text-center">
          {t("elderConsent.intro")}
        </Text>
      </View>

      <Card className="mt-6 gap-2">
        <View className="flex-row items-center gap-3">
          <Ionicons name="location" size={26} color={colors.brand[500]} />
          <Text variant="title" className="flex-1">
            {t("elderConsent.locationTitle")}
          </Text>
          <Toggle
            value={location}
            onValueChange={onLocationToggle}
            accessibilityLabel={t("elderConsent.locationTitle")}
          />
        </View>
        <Text variant="body" color="muted">
          {t("elderConsent.locationBody")}
        </Text>
      </Card>

      <Card className="mt-3 gap-2">
        <View className="flex-row items-center gap-3">
          <Ionicons name="medkit" size={26} color={colors.danger[500]} />
          <Text variant="title" className="flex-1">
            {t("elderConsent.healthTitle")}
          </Text>
          <Toggle
            value={health}
            onValueChange={setHealth}
            accessibilityLabel={t("elderConsent.healthTitle")}
          />
        </View>
        <Text variant="body" color="muted">
          {t("elderConsent.healthBody")}
        </Text>
      </Card>

      <Text variant="caption" color="muted" className="mt-4 text-center">
        {location || health ? t("elderConsent.footerOn") : t("elderConsent.footerOff")}
      </Text>

      <Button
        label={t("elderConsent.confirm")}
        size="lg"
        loading={busy}
        onPress={onConfirm}
        className="mt-4"
      />
    </ScreenContainer>
  );
}
