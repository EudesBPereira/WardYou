/** Helpers puros do card de SOS recebido/enviado. */

/** `tel:` so com digitos e "+". Devolve null se nao parece um telefone. */
export function telUrl(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const cleaned = phone.replace(/[^\d+]/g, "");
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length < 8) return null;
  return `tel:${cleaned}`;
}

/** Link universal: abre o app de mapas no Android/iOS e o Google Maps na web. */
export function mapsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
}

export function hasCoords(s: { latitude?: number | null; longitude?: number | null }): s is {
  latitude: number;
  longitude: number;
} {
  return typeof s.latitude === "number" && typeof s.longitude === "number";
}

export type IncomingAckState =
  | { kind: "none" }
  | { kind: "me" }
  | { kind: "other"; name: string | null };

/**
 * Quem confirmou que esta indo. `localAckByMe` cobre a janela entre o toque em
 * "Estou indo" e a resposta do servidor chegar na lista.
 */
export function incomingAckState(
  s: { acknowledgedAt?: string | null; acknowledgedByUserId?: string | null; acknowledgedByName?: string | null },
  myUserId: string | null | undefined,
  localAckByMe: boolean,
): IncomingAckState {
  if (localAckByMe) return { kind: "me" };
  if (!s.acknowledgedAt) return { kind: "none" };
  if (s.acknowledgedByUserId && myUserId && s.acknowledgedByUserId === myUserId) return { kind: "me" };
  return { kind: "other", name: s.acknowledgedByName ?? null };
}

/**
 * Para quantas pessoas o alerta saiu. O servidor e a fonte da verdade
 * (`recipientCount`); sem ele, estima pelos membros ativos da familia exceto o
 * proprio. `null` = nao da para afirmar nada.
 */
export function sentRecipientCount(
  s: { recipientCount?: number | null } | undefined,
  activeOtherMembers: number | null,
): number | null {
  if (typeof s?.recipientCount === "number") return s.recipientCount;
  return activeOtherMembers;
}
