import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import * as Location from "expo-location";
import { useMocks } from "@/lib/env";
import { useMyProfile } from "@/features/profile/queries";
import { getPushPermissionStatus } from "@/services/push/pushService";
import { requestLocationWithPriming, requestPushWithPriming, wasPrimingDismissed } from "./flows";
import { capabilities } from "@/lib/platformCapabilities";

/** Respiro para a home pintar antes da primeira tela cheia. */
const DELAY_MS = 900;

/**
 * Priming de primeiro uso (UX #9 / R8): em vez de dois pedidos do sistema a
 * frio no primeiro render (notificacao no AuthGate, localizacao na home), mostra
 * UMA tela explicando o porque, e so depois o pedido do sistema.
 *
 *  - Montado uma vez no layout das abas: so existe com a pessoa logada, com
 *    perfil conhecido e fora do onboarding/aprovacao pendente.
 *  - Nao roda no celular da CRIANCA onde ha assistente de configuracao
 *    (`/child-setup`, so Android): ele e dono desses dois pedidos la, com
 *    explicacao para o adulto que esta configurando. No iPhone nao ha
 *    assistente (lib/platformCapabilities), entao ninguem mais pediria
 *    notificacao/localizacao: aqui o priming roda tambem para a crianca.
 *  - "Agora não" e lembrado: o pedido automatico nao volta a cada abertura. O
 *    cartao de protecao continua listando o item (`pushUndetermined` /
 *    `locationPermission`) com o botao que reabre o priming.
 *  - Notificacao antes de localizacao: sem push o SOS da familia nao chega.
 */
export function FirstRunPriming() {
  const { data: profile } = useMyProfile();
  const ranRef = useRef(false);
  const appProfile = profile?.appProfile;

  useEffect(() => {
    if (ranRef.current || useMocks || Platform.OS === "web" || !appProfile) return;
    if (appProfile === "child" && capabilities.childDeviceEnforcement) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      ranRef.current = true;
      void (async () => {
        try {
          if ((await getPushPermissionStatus()) === "undetermined" && !(await wasPrimingDismissed("pushPriming"))) {
            if (cancelled) return;
            await requestPushWithPriming();
          }
          const fg = await Location.getForegroundPermissionsAsync();
          if (
            !cancelled &&
            fg.status !== "granted" &&
            // "Nunca perguntado" (e nao canAskAgain, que mente no Android): o
            // priming automatico so aparece uma vez, a frio; o resto e pelo
            // cartao de protecao, por gesto do usuario.
            fg.status === "undetermined" &&
            !(await wasPrimingDismissed("locationPriming"))
          ) {
            await requestLocationWithPriming();
          }
        } catch {
          /* priming e cortesia: nunca derruba a home */
        }
      })();
    }, DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [appProfile]);

  return null;
}
