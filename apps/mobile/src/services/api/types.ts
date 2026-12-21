// API DTOs mirrored from the existing backend contracts (WardYou.Contracts) and
// domain entities. These are the wire shapes the mobile client speaks.

// ---- Auth ----
export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  fullName: string;
  email: string;
  phoneNumber?: string;
  password: string;
  confirmPassword: string;
  /** Versao dos Termos/Politica aceitos (K1). Ver TERMS_VERSION em lib/legal. */
  acceptedTermsVersion: string;
  birthYear?: number;
}

export interface AuthResponse {
  userId: string;
  fullName: string;
  email: string;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  refreshTokenExpiresAt: string;
  avatarUrl?: string | null;
  /** So no cadastro quando `birthYear` foi enviado: true = menor de 18 pela declaracao. */
  isMinor?: boolean;
}

export interface RefreshTokenRequest {
  refreshToken: string;
}

export interface RegisterDeviceRequest {
  deviceName: string;
  platform: string;
  pushToken?: string;
  publicKey?: string;
}

// ---- Domain enums (string-friendly) ----
export type FamilyRole = "admin" | "guardian" | "member" | "child" | "elder" | "dependent";
export type MemberStatus = "online" | "offline" | "alert";
export type TripType = "individual" | "group" | "temporary";
// "expired": an SOS nobody acknowledged within the server-side TTL, closed
// automatically (see expireOverdueSos in apps/api/src/routes/sos.ts). Distinct
// from "closed", which always means a person ended it.
export type SosStatus = "active" | "acknowledged" | "closed" | "expired";

// ---- Family ----
export type MembershipStatus = "pending" | "active";

export interface FamilyMemberDto {
  id: string;
  familyId: string;
  userId?: string | null;
  displayName: string;
  /** Raw nickname only — empty when the member has no custom nickname set
   *  (i.e. `displayName` is just their real name). Used to edit/prefill, since
   *  `displayName` alone can't tell "no nickname" apart from "nickname happens
   *  to equal the real name". */
  nickname?: string;
  avatarUrl?: string | null;
  role: FamilyRole;
  status: MemberStatus;
  membershipStatus: MembershipStatus;
  age?: number | null;
  relationshipLabel?: string | null;
  batteryLevel?: number | null;
  lastLocationLabel?: string | null;
  lastSeenAt?: string | null;
}

export interface FamilyDto {
  id: string;
  name: string;
  description?: string | null;
  inviteCode: string;
  members: FamilyMemberDto[];
}

export interface FamilySummaryDto {
  id: string;
  name: string;
  description?: string | null;
  inviteCode: string;
  memberCount: number;
  myRole: FamilyRole;
  /** STATUS of the API (0 = waiting for approval, 1 = active). */
  myStatus?: number;
}

export interface FamilyInviteDto {
  id: string;
  familyId: string;
  email?: string | null;
  inviteCode: string;
  inviteLink: string;
  expiresAt: string;
  isActive: boolean;
  isUsed: boolean;
}

export interface CreateFamilyRequest {
  name: string;
  description?: string;
}

// ---- Trips (travel groups) ----
export interface TripDto {
  id: string;
  name: string;
  type: TripType;
  /** Open (not closed nor over) -- includes a trip that has not started yet. */
  isActive: boolean;
  hasStarted: boolean;
  /** Must THIS phone be sending its position now? (running + I agreed to share) */
  isSharing: boolean;
  startsAt: string;
  endsAt: string;
  memberCount: number;
  closedAt?: string | null;
}

export interface CreateTripRequest {
  name: string;
  type?: TripType;
  /** ISO datetime. When omitted the server defaults the trip to 4h. */
  startsAt?: string;
  endsAt?: string;
  allowMembersToSeeEachOther?: boolean;
}

export interface UpdateTripRequest {
  name?: string;
  type?: TripType;
  endsAt?: string;
  allowMembersToSeeEachOther?: boolean;
}

/** An active member of a travel group (GET /travels/:id/members). */
export interface TripMemberDto {
  id: string;
  userId: string;
  fullName: string;
  isCreator: boolean;
  isMe: boolean;
  shareLiveLocation: boolean;
  shareBatteryStatus: boolean;
  receiveSosAlerts: boolean;
  joinedAt: string;
}

/** A trip member plus their latest travel position (GET /travels/:id/map). */
export interface TripMapMemberDto {
  userId: string;
  fullName: string;
  avatarUrl?: string | null;
  isMe: boolean;
  isCreator: boolean;
  isOnline: boolean;
  canViewLocation: boolean;
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  batteryLevel?: number | null;
  capturedAt?: string | null;
}

export interface TripMapDto {
  travelGroupId: string;
  name: string;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  hasStarted: boolean;
  allowMembersToSeeEachOther: boolean;
  createdByUserId: string;
  members: TripMapMemberDto[];
}

export interface TripInviteDto {
  inviteId: string;
  travelGroupId: string;
  inviteCode: string;
  expiresAt: string;
  inviteLink: string;
}

// ---- SOS ----
export interface SosEventDto {
  id: string;
  status: SosStatus;
  triggeredAt: string;
  latitude?: number | null;
  longitude?: number | null;
  /** Para quantas pessoas o alerta saiu (servidor). Opcional: o cliente so
   *  afirma "Enviado para N" quando sabe — ver sentRecipientCount. */
  recipientCount?: number | null;
  /** Quem confirmou que esta indo (opcional, servidor). */
  acknowledgedAt?: string | null;
  acknowledgedByUserId?: string | null;
  acknowledgedByName?: string | null;
}

/** Um SOS acionado por OUTRO membro da família — ver useIncomingSos. */
export interface IncomingSosDto extends SosEventDto {
  triggeredByName: string | null;
  acknowledgedAt: string | null;
  /** Opcionais — o card so mostra o que vier: Ligar exige telefone no perfil. */
  triggeredByUserId?: string | null;
  triggeredByPhone?: string | null;
  batteryLevel?: number | null;
  canClose?: boolean;
}


export interface TriggerSosRequest {
  familyId?: string;
  latitude?: number;
  longitude?: number;
  sendLocation: boolean;
  /** 0..100; sem ele o servidor usa a bateria do ultimo ponto do aparelho. */
  batteryLevel?: number;
}

// ---- Location ----
export interface LocationUpdateRequest {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  batteryLevel?: number;
  isCharging?: boolean;
}

/** A family member plus their last known position (GET /families/map). */
export interface FamilyMapMemberDto extends FamilyMemberDto {
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  locationCapturedAt?: string | null;
  canViewLocation: boolean;
}

export interface RecordLocationRequest {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  batteryLevel?: number;
  isCharging?: boolean;
  /** Reverse-geocoded place ("Rua X · Bairro") — fills "Último lugar". */
  locationLabel?: string;
}
