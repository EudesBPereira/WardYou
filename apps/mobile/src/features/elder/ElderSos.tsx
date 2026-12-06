import { Alert, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Card, Text, Button, HoldButton } from "@/components/ui";
import { getPositionSafe } from "@/services/location/locationService";
import { useMyFamilies, useReportLocation } from "@/features/family/queries";
import { useActiveSos, useTriggerSos, useCloseSos } from "@/features/sos/queries";

// Mesmo avanco da aba SOS (app/(tabs)/sos.tsx): o alerta e a obrigacao, a
// posicao e enriquecimento -- se o GPS demorar, o alerta sai sem ele e a
// posicao vai depois.
const LOCATION_HEADSTART_MS = 2500;

/**
 * SOS direto na home do idoso: o MESMO HoldButton e a mesma mecanica de
 * disparo da aba SOS (segurar, silencioso, alerta sai mesmo sem GPS). Antes o
 * botao grande so navegava para a aba SOS, onde era preciso descobrir que se
 * deve SEGURAR -- duas etapas, numa emergencia.
 *
 * O disparo replica `fireSos` de app/(tabs)/sos.tsx (que e uma funcao interna
 * da tela, nao um hook reutilizavel): se um dia for extraido para
 * features/sos, esta tela deve passar a usar a versao compartilhada.
 */
export function ElderSos() {
  const { t } = useTranslation();
  const { data: families = [], isSuccess: familiesLoaded } = useMyFamilies();
  const { data: activeSos = [] } = useActiveSos();
  const trigger = useTriggerSos();
  const close = useCloseSos();
  const reportLocation = useReportLocation();
  const active = activeSos.length > 0;

  async function fire() {
    const fix = getPositionSafe();
    const quick = await Promise.race([
      fix,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), LOCATION_HEADSTART_MS)),
    ]);
    await trigger.mutateAsync({
      familyId: families[0]?.id,
      latitude: quick?.latitude,
      longitude: quick?.longitude,
      sendLocation: !!quick,
    });
    if (quick) return;
    void fix
      .then((late) => {
        if (!late) return;
        reportLocation.mutate({
          latitude: late.latitude,
          longitude: late.longitude,
          accuracyMeters: late.accuracy,
        });
      })
      .catch(() => {});
  }

  async function handleActivate() {
    try {
      await fire();
    } catch {
      Alert.alert(t("sos.title"), t("sos.sendError"));
    }
  }

  function handleCancel() {
    Alert.alert(t("sos.title"), t("sos.cancelConfirm"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("sos.cancelActive"),
        style: "destructive",
        onPress: () =>
          activeSos.forEach((s) =>
            close.mutate(s.id, { onError: () => Alert.alert(t("sos.title"), t("common.genericError")) }),
          ),
      },
    ]);
  }

  return (
    <Card className="mt-2 items-center gap-3 border border-danger-500/30 py-6">
      <Text variant="h2" color="danger" className="text-center">
        {t("elderHome.sosTitle")}
      </Text>
      <HoldButton
        silent
        onDark={false}
        onActivate={handleActivate}
        activated={active}
        idleLabel={t("sos.holdButton")}
        holdingLabel={t("sos.holdingButton")}
        activatedLabel={t("sos.sentButton")}
        hint={t("elderHome.sosHint")}
      />
      {active ? (
        <View className="w-full gap-3 px-2">
          <Text variant="body-strong" className="text-center">
            {t("elderHome.sosSent")}
          </Text>
          <Button
            label={t("sos.cancelActive")}
            variant="secondary"
            icon="close-circle-outline"
            size="lg"
            onPress={handleCancel}
            loading={close.isPending}
          />
        </View>
      ) : null}
      {familiesLoaded && families.length === 0 ? (
        <Text variant="body" color="muted" className="px-2 text-center">
          {t("elderHome.sosNoFamily")}
        </Text>
      ) : null}
    </Card>
  );
}
