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
