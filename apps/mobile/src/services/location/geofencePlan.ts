/**
 * Plano de cercas (Geofencing API do Play Services) para os alertas de zona.
 *
 * Puro e testavel de proposito (mesmo motivo de presenceTrackingRules.ts): o
 * runner de teste do Node nao resolve o alias `@/` nem modulos nativos.
 *
 * POR QUE DUAS CERCAS POR ZONA -- o servidor (apps/api/src/lib/zoneRules.ts,
 * `nextInside`) decide dentro/fora com HISTERESE: "entrou" exige distancia <=
 * raio; "saiu" exige distancia > raio + `exitMargin(raio)`. Uma cerca unica no
 * raio nominal dispara com a posicao BEM na borda, onde o servidor ainda diz
 * "dentro" na saida (margem) e pode dizer "fora" na entrada (erro de GPS) -- e o
 * alerta se perderia sem aviso. Entao:
 *   - cerca de ENTRADA: menor que o raio (`raio - folga`) -> ao disparar, o
 *     aparelho ja esta dentro do raio que o servidor confere;
 *   - cerca de SAIDA: maior que `raio + margem` (+ folga) -> ao disparar, ja
 *     passou do limiar de saida do servidor.
 * Ambas existem SEMPRE, mesmo com notifyOnEntry/notifyOnExit desligado: o
 * servidor precisa do estado dentro/fora para a transicao seguinte e ele mesmo
 * filtra quem recebe aviso.
 *
 * A constante de margem ESPELHA a do servidor. Se `zoneRules.ts` mudar, mude
 * aqui -- `geofencePlan.test.ts` trava os valores.
 */

/** Espelho de EXIT_MARGIN_MIN_M / EXIT_MARGIN_RATIO de apps/api/src/lib/zoneRules.ts. */
export const EXIT_MARGIN_MIN_M = 50;
export const EXIT_MARGIN_RATIO = 0.2;

/** Folga extra (m) sobre o limiar do servidor: absorve o erro do fix e a latencia do disparo. */
export const SLACK_RATIO = 0.1;
export const SLACK_MIN_M = 10;
export const SLACK_MAX_M = 40;
/** Cerca de entrada nunca menor que isto (abaixo disso o Play Services nao e confiavel). */
export const MIN_ENTER_RADIUS_M = 30;
/** Limite do Play Services: 100 cercas por app e usuario do aparelho. */
export const MAX_FENCES = 100;

export function exitMargin(radiusM: number): number {
  return Math.max(EXIT_MARGIN_MIN_M, radiusM * EXIT_MARGIN_RATIO);
}

export function slack(radiusM: number): number {
  return Math.min(SLACK_MAX_M, Math.max(SLACK_MIN_M, radiusM * SLACK_RATIO));
}

export function enterRadius(radiusM: number): number {
  return Math.max(MIN_ENTER_RADIUS_M, radiusM - slack(radiusM));
}

export function exitRadius(radiusM: number): number {
  return radiusM + exitMargin(radiusM) + slack(radiusM);
}

/** So o que o plano precisa de uma zona (subconjunto de ZoneDto). */
export interface PlanZone {
  id: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  isActive: boolean;
  /** Vazio = vale para todos; senao, so para estes usuarios (igual ao servidor). */
  memberUserIds: string[];
}

export interface GeofenceSpec {
  /** `<zoneId>|in` ou `<zoneId>|out`. */
  id: string;
  lat: number;
  lng: number;
  radius: number;
  transition: "enter" | "exit";
}

function validZone(z: PlanZone): boolean {
  return (
    !!z.id &&
    z.isActive &&
    Number.isFinite(z.latitude) && z.latitude >= -90 && z.latitude <= 90 &&
    Number.isFinite(z.longitude) && z.longitude >= -180 && z.longitude <= 180 &&
    Number.isFinite(z.radiusMeters) && z.radiusMeters > 0
  );
}

/**
 * Cercas desta conta. `zones` pode vir de varias familias; zona repetida (mesmo
 * id) conta uma vez. Ordem estavel por id (a assinatura nao muda a toa) e corte
 * em MAX_FENCES (2 por zona -> 50 zonas).
 */
export function planGeofences(zones: PlanZone[], userId: string | null | undefined): GeofenceSpec[] {
  if (!userId) return [];
  const byId = new Map<string, PlanZone>();
  for (const z of zones) {
    if (!validZone(z)) continue;
    if (z.memberUserIds.length > 0 && !z.memberUserIds.includes(userId)) continue;
    byId.set(z.id, z);
  }
  const sorted = [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out: GeofenceSpec[] = [];
  for (const z of sorted) {
    if (out.length + 2 > MAX_FENCES) break;
    out.push({
      id: `${z.id}|in`,
      lat: z.latitude,
      lng: z.longitude,
      radius: Math.round(enterRadius(z.radiusMeters) * 10) / 10,
      transition: "enter",
    });
    out.push({
      id: `${z.id}|out`,
      lat: z.latitude,
      lng: z.longitude,
      radius: Math.round(exitRadius(z.radiusMeters) * 10) / 10,
      transition: "exit",
    });
  }
  return out;
}

/** Texto estavel do plano: igual => nao precisa re-registrar nem repetir o relato de linha de base. */
export function planSignature(plan: GeofenceSpec[]): string {
  return plan.map((f) => `${f.id}:${f.lat}:${f.lng}:${f.radius}`).join(";");
}

export interface GeofenceGate {
  /** Sessao real (nao mocks, nao web). */
  enabled: boolean;
  /** Autoconsentimento LocationSharing ativo (mesma regra da presenca). */
  consentActive: boolean;
  /** Permissao real do SO; so "always" entrega com o app fechado. */
  permission: "always" | "foreground" | "denied" | null;
}

/**
 * As cercas devem estar registradas agora? Mesmos portoes da presenca
 * (presenceTrackingRules.ts) MENOS a pausa por viagem: viagem ativa nao dispensa
 * o aviso de zona.
 */
export function shouldRegisterGeofences(g: GeofenceGate): boolean {
  return g.enabled && g.consentActive && g.permission === "always";
}
