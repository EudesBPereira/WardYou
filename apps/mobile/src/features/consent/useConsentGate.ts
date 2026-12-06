import { useEffect } from "react";
import { useMyProfile } from "@/features/profile/queries";
import { useConsents } from "@/features/consent/queries";
import { useSession } from "@/stores/session";
import { useConsentGates } from "@/stores/consentGates";
import { useMocks } from "@/lib/env";

export type ConsentGateRoute = "/elder-consent" | "/child-notice";

/**
 * Decide se o aparelho deve ser levado a uma tela de consentimento/aviso ANTES
 * de usar o app (consumido pelo AuthGate em app/_layout.tsx):
 *
 *  - idoso (D6): tela de consentimento proprio (localizacao + saude) ate ele
 *    DECIDIR -- aceitando ou recusando. Recusar tambem conta como decidir, para
 *    a tela nao reaparecer a cada abertura.
 *  - crianca (E8/ECA Digital art. 17 e 19): aviso "O WardYou esta ligado neste
 *    celular", uma vez; depois fica acessivel pela home da crianca.
 *
 * Devolve `null` enquanto algo ainda carrega (nunca redireciona no escuro) e
 * quando nao ha nada a mostrar.
 */
export function useConsentGateTarget(): ConsentGateRoute | null {
  const userId = useSession((s) => s.session?.userId);
  const { data: profile } = useMyProfile();
  const { data: consents } = useConsents();
  const hydrated = useConsentGates((s) => s.hydrated);
  const flags = useConsentGates((s) => (userId ? s.byUser[userId] : undefined));

  useEffect(() => {
    void useConsentGates.getState().hydrate();
  }, []);

  if (useMocks || !userId || !profile || !hydrated) return null;

  if (profile.appProfile === "child" && !flags?.childNoticeSeen) return "/child-notice";

  if (profile.appProfile === "elder" && consents && !flags?.elderDecided) {
    // Ja consentiu antes (ex.: reinstalou)? Nao pergunta de novo.
    const already = consents.some((c) => c.isActive && (c.type === "LocationSharing" || c.type === "HealthData"));
    if (!already) return "/elder-consent";
  }
  return null;
}
