import { Alert, Linking, Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Text } from "@/components/ui";
import { emergencyTelUrl } from "./emergencyNumbers";
import { deviceEmergency, useEmergency } from "./useEmergency";

/**
 * Aviso permanente e discreto: o WardYou avisa a familia, NAO chama a policia
 * nem o SAMU (CDC art. 6 III / 31). Os numeros vem do pais configurado no
 * aparelho (ver emergencyNumbers.ts); pais fora da tabela cai em 112.
 */
export function EmergencyNotice({ className }: { className?: string }) {
  const { t } = useTranslation();
  const emergency = useEmergency();

  async function dial(number: string) {
    try {
      await Linking.openURL(emergencyTelUrl(number));
    } catch {
      Alert.alert(t("sos.title"), t("common.genericError"));
    }
  }

  return (
    <View className={className}>
      <View className="flex-row items-start gap-2">
        <Ionicons name="information-circle-outline" size={16} color="#9FB3C8" />
        <Text variant="caption" color="inverse" className="flex-1 opacity-80">
          {t("sos.emergencyNotice", { emergency: emergency.text })}
        </Text>
      </View>
      <View className="mt-2 flex-row flex-wrap gap-2">
        {emergency.numbers.map((n) => (
          <Pressable
            key={n.number}
            accessibilityRole="button"
            accessibilityLabel={t("sos.emergency.callLabel", { number: n.number, service: emergency.label(n.service) })}
            onPress={() => dial(n.number)}
            className="min-h-[44px] min-w-[72px] flex-1 items-center justify-center rounded-lg border border-white/25 px-2 py-1.5 active:opacity-70"
          >
            <Text variant="body-strong" color="inverse">
              {n.number}
            </Text>
            <Text variant="caption" color="inverse" className="opacity-80">
              {emergency.label(n.service)}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** Disca o numero de emergencia principal do pais do aparelho (BR 190, EUA 911, UE 112...). */
export async function dialEmergency() {
  try {
    await Linking.openURL(emergencyTelUrl(deviceEmergency().primary));
  } catch {
    /* sem app de telefone */
  }
}
