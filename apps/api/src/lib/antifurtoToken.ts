import type { FastifyInstance } from "fastify";
import { ANTIFURTO_AUDIENCE, ANTIFURTO_SCOPE, ANTIFURTO_TOKEN_DAYS, antifurtoVerifyOptions } from "./jwtOptions.js";

// So o necessario da instancia: deixa o teste unitario montar um Fastify minimo
// com @fastify/jwt, sem o server.ts inteiro.
type JwtApp = Pick<FastifyInstance, "jwt">;

const DAY_MS = 24 * 60 * 60_000;

/** Emite o token escopado do antifurto. Devolve tambem o vencimento, para o nativo agendar a renovacao. */
export function signAntifurtoToken(app: JwtApp, userId: string, issuer: string, now: number = Date.now()) {
  // iss/aud AQUI e nao no plugin: opcoes por chamada SUBSTITUEM as do plugin
  // (ver o comentario em routes/auth.ts), entao sem elas o token sairia sem aud.
  // O cast e porque o payload tipado do plugin (types.d.ts) e o do access token.
  const token = app.jwt.sign({ sub: userId, scope: ANTIFURTO_SCOPE } as unknown as { sub: string; email: string; name: string }, {
    expiresIn: `${ANTIFURTO_TOKEN_DAYS}d`,
    iss: issuer,
    aud: ANTIFURTO_AUDIENCE,
  });
  return { token, expiresAt: new Date(now + ANTIFURTO_TOKEN_DAYS * DAY_MS).toISOString() };
}

/**
 * Verifica o token escopado e devolve o userId, ou `null` se QUALQUER coisa
 * estiver errada (assinatura, iss, aud, exp ausente/vencido, scope). Nunca
 * lanca: o chamador so precisa saber "pode" ou "nao pode" e responder 401.
 *
 * O `scope` e conferido a mao porque o fast-jwt so valida claims registrados;
 * `requiredClaims` garante que ele EXISTE e a comparacao garante o valor.
 */
export function verifyAntifurtoToken(app: JwtApp, token: string, issuer: string): string | null {
  try {
    const p = app.jwt.verify<{ sub?: string; scope?: string }>(token, antifurtoVerifyOptions(issuer));
    if (p.scope !== ANTIFURTO_SCOPE) return null;
    if (typeof p.sub !== "string" || !p.sub) return null;
    return p.sub;
  } catch {
    return null;
  }
}
