import { useEffect, useState } from "react";
import { Alert, Linking, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, MapPreview, Text } from "@/components/ui";
import { colors } from "@/theme";
import { useAgoLabel } from "@/lib/useAgoLabel";
import { formatSeenAt } from "@/lib/formatTime";
import { reverseGeocodeLabel } from "@/services/location/locationService";
import { useSession } from "@/stores/session";
import { useFamilyMap } from "@/features/family/queries";
import { useAcknowledgeSos, useCloseSos } from "./queries";
import { hasCoords, incomingAckState, mapsUrl, telUrl } from "./sosCard";
import type { IncomingSosDto } from "@/services/api/types";

/**
 * SOS de OUTRO membro da familia. Tela de estresse: tres acoes grandes e
 * obvias -- Estou indo, Ligar, Ver no mapa -- e o essencial (quem, onde, ha
 * quanto tempo) sem o responsavel precisar sair do app para descobrir.
 *
 * "Ligar" so aparece quando ha telefone no perfil de quem acionou; um botao que
 * nao pode funcionar nao fica na tela.
 */
export function IncomingSosCard({ sos }: { sos: IncomingSosDto }) {
  const { t } = useTranslation();
  const ago = useAgoLabel();
  const myUserId = useSession((s) => s.session?.userId ?? null);
  const acknowledge = useAcknowledgeSos();
  const close = useCloseSos();
  const { data: members = [] } = useFamilyMap();

  const name = sos.triggeredByName;
  const coords = hasCoords(sos) ? { latitude: sos.latitude, longitude: sos.longitude } : null;
  const phoneUrl = telUrl(sos.triggeredByPhone);

  // Bateria: o servidor pode mandar junto; senao, a do mapa da familia (que ja
  // respeita o consentimento de localizacao/dispositivo).
  const memberFromMap = sos.triggeredByUserId ? members.find((m) => m.userId === sos.triggeredByUserId) : undefined;
  const batteryRaw = sos.batteryLevel ?? (memberFromMap?.battery ?? null);
  const battery = typeof batteryRaw === "number" && batteryRaw > 0 ? Math.round(batteryRaw) : null;

  // Endereco por geocodificacao reversa, melhor esforco (nao existe na web).
  const [address, setAddress] = useState<string | null>(null);
  useEffect(() => {
    if (!coords) return;
    let cancelled = false;
    reverseGeocodeLabel(coords).then((label) => {
      if (!cancelled) setAddress(label);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sos.latitude, sos.longitude]);

  const ack = incomingAckState(
    sos,
    myUserId,
    acknowledge.isSuccess && acknowledge.variables === sos.id,
  );

  async function open(url: string) {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(t("sos.title"), t("common.genericError"));
    }
  }

  // Um SOS respondido nao expira sozinho: sem isto, se quem pediu ajuda nao
  // conseguisse cancelar, o alerta ficava aberto para sempre na home da familia.
  function confirmClose() {
    Alert.alert(t("sos.title"), t("sos.closeOtherConfirm", { name: name ?? t("sos.someone") }), [
      { text: t("sos.keepActive"), style: "cancel" },
      {
        text: t("sos.endActive"),
        style: "destructive",
        onPress: () => close.mutate(sos.id, { onError: () => Alert.alert(t("sos.title"), t("common.genericError")) }),
      },
    ]);
  }

  function seeOnMap() {
    if (coords) void open(mapsUrl(coords.latitude, coords.longitude));
    else router.navigate("/family-map" as never);
  }

  const agoText = ago(sos.triggeredAt);
  const title = name ? t("sos.incomingTitleNamed", { name }) : t("sos.incomingTitle");

  return (
    <Card className="mb-3 gap-3 border-2 border-danger-500/70" accessibilityRole="alert">
      <View className="flex-row items-center gap-2">
        <View className="h-3 w-3 rounded-full bg-danger-500" />
        <Text variant="title" color="danger" className="flex-1">
          {title}
        </Text>
      </View>

      <View className="gap-0.5">
        <Text variant="body-strong">
          {agoText ? t("sos.incomingWhen", { ago: agoText, time: formatSeenAt(sos.triggeredAt) }) : formatSeenAt(sos.triggeredAt)}
        </Text>
        {battery !== null ? (
          <Text variant="caption" color="muted">
            {t("sos.incomingBattery", { n: battery })}
          </Text>
        ) : null}
      </View>

      {coords ? (
        <View className="gap-2">
          <Card padded={false} className="overflow-hidden" onPress={seeOnMap}>
            <View pointerEvents="none">
              <MapPreview
                latitude={coords.latitude}
                longitude={coords.longitude}
                height={140}
                markers={[
                  {
                    id: sos.id,
                    latitude: coords.latitude,
                    longitude: coords.longitude,
                    label: name ?? undefined,
                    isOnline: true,
                  },
                ]}
              />
            </View>
          </Card>
          <View className="flex-row items-start gap-2">
            <Ionicons name="location" size={16} color={colors.danger[500]} />
            <Text variant="caption" color="muted" className="flex-1">
              {address ?? `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`}
            </Text>
          </View>
        </View>
      ) : (
        <View className="flex-row items-start gap-2">
          <Ionicons name="location-outline" size={16} color={colors["ink-subtle"]} />
          <Text variant="caption" color="muted" className="flex-1">
            {t("sos.incomingNoLocation")}
          </Text>
        </View>
      )}

      {ack.kind === "none" ? (
        <Text variant="caption" color="muted">
          {t(sos.canClose === false ? "sos.incomingBodyTrip" : "sos.incomingBody")}
        </Text>
      ) : (
        <View className="flex-row items-center gap-2 rounded-xl bg-safe-50 p-3">
          <Ionicons name="checkmark-circle" size={20} color={colors.safe[600]} />
          <Text variant="body-strong" color="safe" className="flex-1">
            {ack.kind === "me"
              ? t("sos.incomingAckedByMe")
              : ack.name
                ? t("sos.incomingAckedByOther", { name: ack.name })
                : t("sos.incomingAckedByOtherUnknown")}
          </Text>
        </View>
      )}

      {ack.kind === "none" ? (
        <Button
          label={t("sos.onMyWay")}
          variant="danger"
          size="lg"
          icon="walk-outline"
          loading={acknowledge.isPending}
          onPress={() =>
            acknowledge.mutate(sos.id, { onError: () => Alert.alert(t("sos.title"), t("common.genericError")) })
          }
        />
      ) : null}

      <View className="flex-row gap-2">
        {phoneUrl ? (
          <Button
            label={name ? t("sos.callNamed", { name: name.split(" ")[0] }) : t("sos.call")}
            variant="secondary"
            size="lg"
            icon="call"
            fullWidth={false}
            className="flex-1"
            onPress={() => open(phoneUrl)}
          />
        ) : null}
        <Button
          label={t("sos.seeOnMap")}
          variant="secondary"
          size="lg"
          icon="map"
          fullWidth={false}
          className="flex-1"
          onPress={seeOnMap}
        />
      </View>

      {sos.canClose && ack.kind !== "none" ? (
        <Button
          label={t("sos.endActive")}
          variant="ghost"
          icon="close-circle-outline"
          loading={close.isPending}
          onPress={confirmClose}
        />
      ) : null}
    </Card>
  );
}
