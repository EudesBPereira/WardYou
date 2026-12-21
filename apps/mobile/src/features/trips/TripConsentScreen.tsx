import { useEffect, useState } from "react";
import { View, ActivityIndicator, Alert } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { ScreenContainer, Card, Text, Button, Toggle } from "@/components/ui";
import { colors } from "@/theme";
import { formatDateTime } from "@/lib/formatTime";
import { ApiError } from "@/services/api/client";
import { requestLocationAlways } from "@/services/location/locationService";
import { pendingTripInvite } from "./pendingTripInvite";
import { acceptTripInvite } from "./useConsumePendingTripInvite";
import { useTripInvitePreview } from "./queries";

function leave() {
  if (router.canGoBack()) router.back();
  else router.dismissTo("/(tabs)/trips");
}

/**
 * K7 / L12 -- aceite explicito para ENTRAR numa viagem.
 *
 * Entrar compartilha localizacao, bateria e alertas de SOS com quem esta na
 * viagem, e quem entra pode nem ser da familia. Antes o app resgatava o
 * convite sozinho, mandando tudo `true`. Agora a pessoa ve o que e
 * compartilhado, com quem, ate quando, e escolhe cada item. Recusar
 * ("Agora nao") descarta o convite; sair da viagem depois continua possivel.
 */
export function TripConsentScreen() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [code, setCode] = useState<string | null>(null);
  const [loadedCode, setLoadedCode] = useState(false);
  const [location, setLocation] = useState(true);
  const [battery, setBattery] = useState(true);
  const [sos, setSos] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pendingTripInvite
      .get()
      .then((c) => setCode(c?.trim() ? c.trim() : null))
      .finally(() => setLoadedCode(true));
  }, []);

  const { data: preview, isLoading, isError, error, isFetching, refetch } = useTripInvitePreview(code);
  // Sem rede nao e "convite invalido": quem lia isso jogava fora um convite bom.
  const invalidInvite = error instanceof ApiError && [400, 404, 409, 410].includes(error.status);

  async function onAccept() {
    if (busy) return;
    setBusy(true);
    try {
      await acceptTripInvite(qc, {
        shareLiveLocation: location,
        shareBatteryStatus: battery,
        receiveSosAlerts: sos,
      });
      // Gesto do usuario: agora que aceitou, e o momento de pedir a localizacao.
      if (location) void requestLocationAlways();
      router.dismissTo("/(tabs)/trips");
    } catch (e) {
      const invalid = e instanceof ApiError && [400, 404, 409, 410].includes(e.status);
      Alert.alert(t("tripConsent.title"), invalid ? t("trips.join.invalid") : t("common.genericError"));
    } finally {
      setBusy(false);
    }
  }

  async function onDecline() {
    await pendingTripInvite.clear();
    leave();
  }

  // Sem codigo guardado (ex.: tela aberta sem convite): nada a aceitar.
  if (loadedCode && !code) {
    return (
      <ScreenContainer scroll={false} contentClassName="flex-1 items-center justify-center gap-4">
        <Text variant="body" color="muted" className="text-center">
          {t("trips.join.invalid")}
        </Text>
        <Button label={t("common.back")} variant="secondary" onPress={leave} />
      </ScreenContainer>
    );
  }

  const expired = !!preview && (preview.isExpired || !preview.isActive);

  return (
    <ScreenContainer>
      <View className="items-center gap-3 pt-6">
        <View className="h-14 w-14 items-center justify-center rounded-full bg-brand-50">
          <Ionicons name="navigate" size={28} color={colors.brand[500]} />
        </View>
        <Text variant="h1" className="text-center">
          {t("tripConsent.title")}
        </Text>
        {preview ? (
          <Text variant="title" className="text-center">
            {preview.travelName}
          </Text>
        ) : null}
      </View>

      {isLoading || !loadedCode ? <ActivityIndicator className="mt-8" color={colors.brand[500]} /> : null}

      {isError ? (
        <Card className="mt-6 gap-3">
          <Text variant="body" color="muted">
            {invalidInvite ? t("trips.join.invalid") : t("common.loadError")}
          </Text>
          {invalidInvite ? null : (
            <Button label={t("common.retry")} loading={isFetching} onPress={() => refetch()} />
          )}
          <Button label={t("tripConsent.decline")} variant="secondary" onPress={onDecline} />
        </Card>
      ) : null}

      {preview ? (
        <>
          <Text variant="body" color="muted" className="mt-4 text-center">
            {t("tripConsent.intro")}
          </Text>

          <Card className="mt-4 gap-3">
            <Row
              icon="location"
              label={t("tripConsent.location")}
              hint={t("tripConsent.locationHint")}
              value={location}
              onChange={setLocation}
            />
            <View className="h-px bg-border" />
            <Row
              icon="battery-half"
              label={t("tripConsent.battery")}
              hint={t("tripConsent.batteryHint")}
              value={battery}
              onChange={setBattery}
            />
            <View className="h-px bg-border" />
            <Row
              icon="alert-circle"
              label={t("tripConsent.sos")}
              hint={t("tripConsent.sosHint")}
              value={sos}
              onChange={setSos}
            />
          </Card>

          <Text variant="body" className="mt-4">
            {t("tripConsent.until", { date: formatDateTime(preview.endsAt) })}
          </Text>
          <Text variant="caption" color="muted" className="mt-1">
            {preview.allowMembersToSeeEachOther ? t("tripConsent.seenByAll") : t("tripConsent.seenByOrganizer")}
          </Text>
          <Text variant="caption" color="muted" className="mt-1">
            {t("tripConsent.revoke")}
          </Text>

          {expired ? (
            <Text variant="body" color="danger" className="mt-4">
              {t("trips.join.invalid")}
            </Text>
          ) : null}

          <Button
            label={t("tripConsent.accept")}
            size="lg"
            loading={busy}
            disabled={expired}
            onPress={onAccept}
            className="mt-5"
          />
          <Button label={t("tripConsent.decline")} variant="ghost" onPress={onDecline} className="mt-2" />
        </>
      ) : null}
    </ScreenContainer>
  );
}

function Row({
  icon,
  label,
  hint,
  value,
  onChange,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View className="flex-row items-center gap-3">
      <Ionicons name={icon} size={22} color={colors.brand[500]} />
      <View className="flex-1">
        <Text variant="title">{label}</Text>
        <Text variant="caption" color="muted">
          {hint}
        </Text>
      </View>
      <Toggle value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  );
}
