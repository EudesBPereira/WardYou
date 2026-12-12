// Opcoes do @fastify/jwt num lugar so: o server.ts registra com elas e o teste
// (jwtClaims.test.ts) exercita EXATAMENTE a mesma configuracao, nao uma copia.
//
// `requiredClaims` e obrigatorio, nao enfeite: no fast-jwt, `allowedIss` e
// `allowedAud` so validam o claim quando ele EXISTE no payload -- um token sem
// `iss`/`aud` passava direto (verifier.js: `if (!(claim in payload)) continue`).
// Achado em 2026-12-06. `exp` tambem: sem ele, um token assinado sem prazo
// valeria para sempre.
export const REQUIRED_JWT_CLAIMS = ["sub", "iss", "aud", "exp"];

export function jwtPluginOptions(secret: string, issuer: string, audience: string) {
  return {
    secret,
    sign: { iss: issuer, aud: audience },
    verify: { allowedIss: issuer, allowedAud: audience, requiredClaims: REQUIRED_JWT_CLAIMS },
  };
}

// --- Token escopado do antifurto nativo -------------------------------------
//
// O servico nativo Android dispara o SOS sozinho, sem o JS do app, e precisa de
// uma credencial que sobreviva ao access token de 15 min. Dar a ele o refresh
// token seria entregar a conta inteira a um processo que roda em background; em
// vez disso ele recebe um JWT de PODER MINIMO: audience propria e claim `scope`,
// valido so para /sos/antifurto/trigger e /sos/antifurto/location.
//
// A separacao e por `aud`: o guard normal verifica allowedAud = audience do app
// (+ requiredClaims com `aud`), entao este token cai la com 401; e o inverso
// vale, porque a verificacao abaixo exige a audience do antifurto.
export const ANTIFURTO_AUDIENCE = "WardYou.Antifurto";
export const ANTIFURTO_SCOPE = "antifurto-trigger";
export const ANTIFURTO_TOKEN_DAYS = 30;

/** Opcoes de verify do token escopado. `scope` nao entra aqui: nao e claim registrado; ver lib/antifurtoToken.ts. */
export function antifurtoVerifyOptions(issuer: string) {
  return {
    allowedIss: issuer,
    allowedAud: ANTIFURTO_AUDIENCE,
    requiredClaims: [...REQUIRED_JWT_CLAIMS, "scope"],
  };
}

// --- Token escopado do geofence nativo ---------------------------------------
//
// Mesmo desenho do antifurto (acima): o receptor de transicao de geofence do
// Android acorda com o app FECHADO, sem JS e sem o access token de 15 min, e
// precisa reportar UMA posicao. Em vez de entregar o refresh token ao nativo
// (a rotacao dele colidiria com a copia do JS), ele recebe um JWT de poder
// minimo: audience propria + scope, valido so para POST /locations/geofence-report
// (grava a posicao DA PROPRIA conta, pelo mesmo recordLocation do POST /locations).
export const GEOFENCE_AUDIENCE = "WardYou.Geofence";
export const GEOFENCE_SCOPE = "geofence-report";
export const GEOFENCE_TOKEN_DAYS = 30;

/** Opcoes de verify do token escopado do geofence. `scope` e conferido a mao (lib/geofenceToken.ts). */
export function geofenceVerifyOptions(issuer: string) {
  return {
    allowedIss: issuer,
    allowedAud: GEOFENCE_AUDIENCE,
    requiredClaims: [...REQUIRED_JWT_CLAIMS, "scope"],
  };
}
