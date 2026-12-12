import type { FastifyInstance } from "fastify";
import { GEOFENCE_AUDIENCE, GEOFENCE_SCOPE, GEOFENCE_TOKEN_DAYS, geofenceVerifyOptions } from "./jwtOptions.js";

// So o necessario da instancia: deixa o teste unitario montar um Fastify minimo
// com @fastify/jwt, sem o server.ts inteiro (mesmo padrao de antifurtoToken.ts).
type JwtApp = Pick<FastifyInstance, "jwt">;

const DAY_MS = 24 * 60 * 60_000;

/** Emite o token escopado do geofence nativo. Devolve tambem o vencimento, para o nativo/JS agendar a renovacao. */
export function signGeofenceToken(app: JwtApp, userId: string, issuer: string, now: number = Date.now()) {
  // iss/aud AQUI e nao no plugin: opcoes por chamada SUBSTITUEM as do plugin
  // (ver o comentario em routes/auth.ts). O cast e porque o payload tipado do
  // plugin e o do access token.
  const token = app.jwt.sign({ sub: userId, scope: GEOFENCE_SCOPE } as unknown as { sub: string; email: string; name: string }, {
    expiresIn: `${GEOFENCE_TOKEN_DAYS}d`,
    iss: issuer,
    aud: GEOFENCE_AUDIENCE,
  });
  return { token, expiresAt: new Date(now + GEOFENCE_TOKEN_DAYS * DAY_MS).toISOString() };
}

/**
 * Verifica o token escopado e devolve o userId, ou `null` se QUALQUER coisa
 * estiver errada (assinatura, iss, aud, exp ausente/vencido, scope). Nunca
 * lanca: o chamador so precisa saber "pode" ou "nao pode" e responder 401.
 */
export function verifyGeofenceToken(app: JwtApp, token: string, issuer: string): string | null {
  try {
    const p = app.jwt.verify<{ sub?: string; scope?: string }>(token, geofenceVerifyOptions(issuer));
    if (p.scope !== GEOFENCE_SCOPE) return null;
    if (typeof p.sub !== "string" || !p.sub) return null;
    return p.sub;
  } catch {
    return null;
  }
}
