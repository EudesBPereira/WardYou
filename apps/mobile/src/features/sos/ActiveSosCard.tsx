import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Text } from "@/components/ui";
import { colors } from "@/theme";
import type { SosEventDto } from "@/services/api/types";
import { useSosAckStore } from "./ackStore";
import { dialEmergency } from "./EmergencyNotice";
import { useEmergency } from "./useEmergency";

/**
 * SOS que EU acionei, com estados verdadeiros -- nunca "sua familia foi
 * avisada" sem saber se alguem recebeu:
 *   - sem familia: ninguem vai receber, e o texto diz isso e oferece o numero de emergencia do pais
 *   - "Enviado para N pessoas" quando o numero e conhecido
 *   - "<nome> viu e esta indo" quando alguem fez acknowledge
 */
export function ActiveSosCard({
  sos,
  noFamily,
  recipients,
  onCancel,
  cancelling,
}: {
  sos: SosEventDto;
  /** Nao ha ninguem para receber (sem familia, ou familia so comigo). */
  noFamily: boolean;
  /** Quantas pessoas receberam; null = nao se sabe. */
  recipients: number | null;
  onCancel: () => void;
  cancelling: boolean;
}) {
  const { t } = useTranslation();
  const emergency = useEmergency();
  const localAck = useSosAckStore((s) => s.acks[sos.id]);

  const acked = sos.status === "acknowledged" || !!sos.acknowledgedAt || !!localAck;
  const ackName = sos.acknowledgedByName ?? localAck?.byName ?? null;

  let headline: string;
  if (acked) {
    headline = ackName ? t("sos.sentAckedBy", { name: ackName }) : t("sos.sentAckedUnknown");
  } else if (noFamily || recipients === 0) {
    headline = t("sos.sentNobody");
  } else if (recipients && recipients > 0) {
    headline = t("sos.sentTo", { count: recipients });
  } else {
    headline = t("sos.sentUnknown");
  }

  const showCall = !acked && (noFamily || recipients === 0);

  return (
    <Card className={`mb-2 gap-3 border ${acked ? "border-safe-500/60" : "border-danger-500/40"}`}>
      <View className="flex-row items-center gap-2">
        <Ionicons
          name={acked ? "checkmark-circle" : "alert-circle"}
          size={22}
          color={acked ? colors.safe[600] : colors.danger[500]}
        />
        <Text variant="title" color={acked ? "safe" : "danger"} className="flex-1">
          {t("sos.activeTitle")}
        </Text>
      </View>
      <Text variant="body-strong">{headline}</Text>
      <Text variant="caption" color="muted">
        {noFamily ? t("sos.sentNobodyBody", { emergency: emergency.text }) : t("sos.activeBody")}
      </Text>
      {showCall ? (
        <Button
          label={t("sos.callEmergency", { number: emergency.primary })}
          variant="danger"
          size="lg"
          icon="call"
          onPress={dialEmergency}
        />
      ) : null}
      <Button
        label={t("sos.cancelActive")}
        variant={showCall ? "secondary" : "danger"}
        size="lg"
        icon="close-circle-outline"
        onPress={onCancel}
        loading={cancelling}
      />
    </Card>
  );
}
