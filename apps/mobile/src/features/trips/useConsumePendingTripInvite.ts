import { useEffect, useRef } from "react";
import { useRouter, useSegments } from "expo-router";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSession } from "@/stores/session";
import { useOnboardingStore } from "@/stores/onboarding";
import { useMyProfile } from "@/features/profile/queries";
import { apiClient } from "@/services/api/client";
import { pendingTripInvite } from "./pendingTripInvite";

/** Escolhas do viajante na tela de aceite (K7). */
export interface TripConsentChoice {
  shareLiveLocation: boolean;
  shareBatteryStatus: boolean;
  receiveSosAlerts: boolean;
}

/** Rota da tela de aceite. TODO caminho que entra numa viagem passa por ela. */
export const TRIP_CONSENT_ROUTE = "/travel/consent";

/**
 * Entra na viagem do convite guardado. So deve ser chamado DEPOIS de a pessoa
 * ter lido e aceitado a tela de aceite (K7 / L12): o servidor exige
 * `consent: true` e responde 400 TRIP_CONSENT_REQUIRED sem ele.
 *
 * Historico: ate 2026-12 o app resgatava o convite sozinho, mandando
 * compartilhar localizacao/bateria/SOS como valores fixos `true`, sem a pessoa
 * escolher nada. Agora o resgate automatico foi trocado por ABRIR a tela de
 * aceite (`useConsumePendingTripInvite` abaixo e `JoinTripInviteScreen`).
 *
 * Joga o erro: quem chama (a tela de aceite) mostra a mensagem certa.
 */
export async function acceptTripInvite(qc: QueryClient, choice: TripConsentChoice): Promise<void> {
  const code = await pendingTripInvite.get();
  if (!code) return;
  await apiClient.post(`/api/v1/travels/invites/${encodeURIComponent(code.trim().toUpperCase())}/accept`, {
    ...choice,
    consent: true,
  });
  await pendingTripInvite.clear();
  qc.invalidateQueries({ queryKey: ["trips"] });
}

/**
 * Cold-start / acabou-de-entrar: se ha um convite de viagem guardado, abre a
 * tela de aceite -- mas so quando a pessoa ja esta num ponto do app em que
 * pode ve-la (perfil carregado, fora de "aguardando aprovacao" e, para conta
 * nova, depois de escolher o modo no onboarding). Senao o AuthGate a levaria
 * de volta para o onboarding e o convite ficaria perdido. Montado uma vez no
 * AuthGate, ao lado de useConsumePendingInvite (familia).
 */
export function useConsumePendingTripInvite() {
  const status = useSession((s) => s.status);
  const router = useRouter();
  const qc = useQueryClient();
  const { data: profile } = useMyProfile();
  const modeByUserId = useOnboardingStore((s) => s.modeByUserId);
  const segments = useSegments();
  // Ja esta numa rota /travel/* (ex.: o proprio link de convite com o app aberto)?
  // Nao empilha uma segunda tela de aceite.
  const onTravelRoute = (segments[0] as string | undefined) === "travel";
  const opened = useRef(false);

  const ready =
    status === "authenticated" &&
    !!profile &&
    profile.appProfile !== "pending" &&
    (profile.appProfile !== "onboarding" || !!modeByUserId[profile.userId]);

  useEffect(() => {
    if (!ready || opened.current || onTravelRoute) return;
    (async () => {
      const code = await pendingTripInvite.get();
      if (!code) return;
      opened.current = true;
      router.push(TRIP_CONSENT_ROUTE as never);
    })();
  }, [ready, onTravelRoute, router, qc]);

  // Sair da conta zera o "ja abri": o proximo login pode ter outro convite.
  useEffect(() => {
    if (status !== "authenticated") opened.current = false;
  }, [status]);
}
