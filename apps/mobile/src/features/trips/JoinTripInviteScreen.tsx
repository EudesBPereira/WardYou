import { useEffect } from "react";
import { View, ActivityIndicator } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ScreenContainer, Text } from "@/components/ui";
import { colors } from "@/theme";
import { useSession } from "@/stores/session";
import { useTranslation } from "react-i18next";
import { pendingTripInvite } from "./pendingTripInvite";
import { TRIP_CONSENT_ROUTE } from "./useConsumePendingTripInvite";

/** Landing for trip invite deep links (wardyou://travel/invite/CODE — see
 *  inviteLink in apps/api/src/routes/trips.ts). Guarda o codigo e leva a pessoa
 *  para a TELA DE ACEITE (K7/L12: entrar numa viagem compartilha localizacao,
 *  bateria e SOS, entao exige consentimento explicito -- o app nao resgata mais
 *  o convite sozinho). Sem sessao, vai para o CADASTRO; o codigo fica guardado e
 *  a tela de aceite abre depois, via useConsumePendingTripInvite. */
export function JoinTripInviteScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ code?: string }>();
  const status = useSession((s) => s.status);
  const code = (params.code ?? "").toString().trim();

  useEffect(() => {
    if (status === "loading") return; // wait for session hydration before routing
    (async () => {
      if (code) await pendingTripInvite.set(code);
      // K7: entrar numa viagem exige aceite explicito. Autenticado -> tela de
      // aceite; sem sessao -> cadastro (o codigo fica guardado e a tela de
      // aceite abre depois, via useConsumePendingTripInvite).
      router.replace((status === "authenticated" ? TRIP_CONSENT_ROUTE : "/(auth)/register") as never);
    })();
  }, [status, code]);

  return (
    <ScreenContainer>
      <View className="flex-1 items-center justify-center gap-4">
        <ActivityIndicator color={colors.brand[500]} />
        <Text variant="body" color="muted">
          {t("trips.join.title")}
        </Text>
      </View>
    </ScreenContainer>
  );
}
