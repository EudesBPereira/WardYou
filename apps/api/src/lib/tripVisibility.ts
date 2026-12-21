// Quem pode ver a posicao de quem numa viagem (travel group).
//
// Politica de stalkerware da Play + LGPD: o compartilhamento da viagem e uma ACAO
// do proprio viajante (entrar com aceite explicito) e vale ENQUANTO A VIAGEM DURA
// ("O compartilhamento termina quando a viagem terminar" -- texto do aceite). Por
// isso, encerrada a viagem (fechada pelo organizador ou vencida), ninguem mais ve a
// ultima posicao dos outros; o proprio viajante continua vendo a sua.

export interface TripVisibilityTrip {
  CreatedByUserId: string;
  AllowMembersToSeeEachOther: boolean;
  IsActive: boolean;
  StartsAt: Date;
  EndsAt: Date;
}

/** Running right now: a trip scheduled for next week shares nothing until it starts. */
export function isTripLive(
  trip: Pick<TripVisibilityTrip, "IsActive" | "StartsAt" | "EndsAt">,
  now: Date = new Date(),
): boolean {
  return trip.IsActive && trip.StartsAt <= now && trip.EndsAt > now;
}

/**
 * Whether `viewerId` may see `member`'s position on this trip. Port of the .NET
 * temp-consent rule, collapsed to its effective behavior: the member must be
 * sharing (ShareLiveLocation), the trip must still be live, and the trip must
 * allow members to see each other -- the creator and the member themselves
 * always can (while it is live; the member always sees their own).
 */
export function canViewTripLocation(
  trip: TripVisibilityTrip,
  member: { UserId: string; ShareLiveLocation: boolean },
  viewerId: string,
  now: Date = new Date(),
): boolean {
  if (member.UserId === viewerId) return true;
  if (!isTripLive(trip, now)) return false;
  if (!member.ShareLiveLocation) return false;
  return trip.AllowMembersToSeeEachOther || trip.CreatedByUserId === viewerId;
}
