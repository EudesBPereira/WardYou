import { Linking, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Text } from "@/components/ui";

/**
 * Aviso permanente e discreto: o WardYou avisa a familia, NAO chama o servico
 * de emergencia (CDC art. 6 III / 31).
 *
 * SEM NUMEROS de proposito (decisao do fundador, 2026-12-26): o app e global, e
 * o pais do aparelho nao diz onde a pessoa esta (viajante, chip estrangeiro).
 * Um numero errado aqui e pior que nenhum. Nao recolocar tabela por pais.
 */
export function EmergencyNotice({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <View className={`flex-row items-start gap-2 ${className ?? ""}`}>
      <Ionicons name="information-circle-outline" size={16} color="#9FB3C8" />
      <Text variant="caption" color="inverse" className="flex-1 opacity-80">
        {t("sos.emergencyNotice")}
      </Text>
    </View>
  );
}

/** Abre o discador VAZIO: quem liga digita o numero de onde esta. */
export async function openDialer() {
  try {
    await Linking.openURL("tel:");
  } catch {
    /* sem app de telefone */
  }
}
