import { Alert, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useEmergency } from "@/features/sos/useEmergency";
import { Card, Text, Button, HoldButton } from "@/components/ui";
import { useMyFamilies } from "@/features/family/queries";
import { useActiveSos, useCloseSos } from "@/features/sos/queries";
import { useFireSos } from "@/features/sos/useFireSos";

/**
 * SOS direto na home do idoso: o MESMO HoldButton e a mesma mecanica de
 * disparo da aba SOS (segurar, silencioso, alerta sai mesmo sem GPS). Antes o
 * botao grande so navegava para a aba SOS, onde era preciso descobrir que se
 * deve SEGURAR -- duas etapas, numa emergencia.
 */
export function ElderSos() {
  const { t } = useTranslation();
  const emergency = useEmergency();
  const { data: families = [], isSuccess: familiesLoaded } = useMyFamilies();
  const { data: activeSos = [] } = useActiveSos();
  const { fire, retrying } = useFireSos();
  const close = useCloseSos();
  const active = activeSos.length > 0;

  async function handleActivate() {
    try {
      await fire(families[0]?.id);
    } catch {
      Alert.alert(t("sos.title"), t("sos.sendError"));
    }
  }

  function handleCancel() {
    Alert.alert(t("sos.title"), t("sos.cancelConfirm"), [
      { text: t("sos.keepActive"), style: "cancel" },
      {
        text: t("sos.endActive"),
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
      {retrying && !active ? (
        <Text variant="body-strong" color="danger" className="px-2 text-center">
          {t("sos.sendingOffline")}
        </Text>
      ) : null}
      {familiesLoaded && families.length === 0 ? (
        <Text variant="body" color="muted" className="px-2 text-center">
          {t("elderHome.sosNoFamily", { emergency: emergency.text })}
        </Text>
      ) : null}
    </Card>
  );
}
