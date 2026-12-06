import { Alert, Linking, Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Text } from "@/components/ui";

/**
 * Aviso permanente e discreto: o WardYou avisa a familia, NAO chama a policia
 * nem o SAMU (CDC art. 6 III / 31). Os numeros 190/192/193 sao do Brasil, entao
 * so aparecem (e so discam) no idioma pt; nos demais o texto manda ligar para o
 * numero de emergencia local, sem inventar numero.
 */
const BR_NUMBERS = [
  { number: "190", labelKey: "sos.emergency.police" },
  { number: "192", labelKey: "sos.emergency.samu" },
  { number: "193", labelKey: "sos.emergency.fire" },
] as const;

export function EmergencyNotice({ className }: { className?: string }) {
  const { t, i18n } = useTranslation();
  const isBrazil = i18n.language?.startsWith("pt");

  async function dial(number: string) {
    try {
      await Linking.openURL(`tel:${number}`);
    } catch {
      Alert.alert(t("sos.title"), t("common.genericError"));
    }
  }

  return (
    <View className={className}>
      <View className="flex-row items-start gap-2">
        <Ionicons name="information-circle-outline" size={16} color="#9FB3C8" />
        <Text variant="caption" color="inverse" className="flex-1 opacity-80">
          {t("sos.emergencyNotice")}
        </Text>
      </View>
      {isBrazil ? (
        <View className="mt-2 flex-row gap-2">
          {BR_NUMBERS.map((n) => (
            <Pressable
              key={n.number}
              accessibilityRole="button"
              accessibilityLabel={t("sos.emergency.callLabel", { number: n.number, service: t(n.labelKey) })}
              onPress={() => dial(n.number)}
              className="min-h-[44px] flex-1 items-center justify-center rounded-lg border border-white/25 px-2 py-1.5 active:opacity-70"
            >
              <Text variant="body-strong" color="inverse">
                {n.number}
              </Text>
              <Text variant="caption" color="inverse" className="opacity-80">
                {t(n.labelKey)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Botao grande para discar 190 — usado quando NINGUEM da familia vai receber. */
export async function dialEmergencyBr() {
  try {
    await Linking.openURL("tel:190");
  } catch {
    /* sem app de telefone */
  }
}
