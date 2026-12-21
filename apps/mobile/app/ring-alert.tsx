import { useEffect, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import * as AppBlock from "@modules/app-block";
import { Text, Button } from "@/components/ui";
import { colors } from "@/theme";
import { ackRing } from "@/features/ring/ringDevice";

/**
 * "Sinal Alto": tela cheia do aparelho TOCADO, aberta pela notificacao do toque
 * (`wardyou://ring-alert?ringId=..&from=..`, ver ringDevice.ts). Mostra QUEM esta
 * chamando e o botao "Estou bem", que cala o som e avisa o responsavel.
 *
 * O link e publico (qualquer app pode abrir `wardyou://`): so mostra algo se o
 * toque esta de fato tocando no nativo. Fora disso cai no "o toque terminou" --
 * nunca exibe um alarme falso nem executa nada alem de PARAR um som.
 */
export default function RingAlertScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ ringId?: string; from?: string }>();
  const ringId = typeof params.ringId === "string" ? params.ringId : "";
  const from = typeof params.from === "string" ? params.from.slice(0, 60) : "";
  const [ringing, setRinging] = useState(() => AppBlock.isRinging());
  const [stopped, setStopped] = useState(false);

  // O toque acaba sozinho (timeout nativo) ou pelo botao da notificacao: acompanha.
  useEffect(() => {
    const id = setInterval(() => setRinging(AppBlock.isRinging()), 1000);
    return () => clearInterval(id);
  }, []);

  function imOk() {
    AppBlock.stopRing();
    setStopped(true);
    setRinging(false);
    // "Atendeu": o responsavel ve que a pessoa respondeu, nao so que tocou.
    if (ringId) void ackRing(ringId, "dismissed");
  }

  const active = ringing && !stopped;

  return (
    <View className="flex-1 items-center justify-center bg-background px-6">
      <View className={`h-28 w-28 items-center justify-center rounded-full ${active ? "bg-brand-50" : "bg-safe-50"}`}>
        <Ionicons
          name={active ? "notifications" : "checkmark-circle"}
          size={60}
          color={active ? colors.brand[500] : colors.safe[500]}
        />
      </View>
      <Text variant="h1" className="mt-6 text-center">
        {active
          ? from
            ? t("ringDevice.screenTitle", { name: from })
            : t("ringDevice.screenTitleNoName")
          : t("ringDevice.screenEnded")}
      </Text>
      {active ? (
        <Text variant="body" color="muted" className="mt-2 text-center">
          {t("ringDevice.screenBody")}
        </Text>
      ) : null}
      <View className="mt-10 w-full">
        {active ? (
          <Button label={t("ringDevice.imOk")} icon="checkmark" fullWidth onPress={imOk} />
        ) : (
          <Button label={t("ringDevice.close")} variant="secondary" fullWidth onPress={() => router.dismissTo("/(tabs)" as never)} />
        )}
      </View>
    </View>
  );
}
