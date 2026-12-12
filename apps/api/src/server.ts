import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import { jwtPluginOptions } from "./lib/jwtOptions.js";
import { ZodError } from "zod";
import { redactUrl } from "./lib/logRedact.js";
import { isRevokedUser } from "./lib/revokedUsers.js";
import { trustProxyHops } from "./lib/clientAccess.js";
import { env } from "./env.js";
import { AppError } from "./lib/errors.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerJoinRoutes } from "./routes/join.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerFamilyRoutes } from "./routes/family.js";
import { registerTripsRoutes } from "./routes/trips.js";
import { registerSosRoutes } from "./routes/sos.js";
import { registerLocationRoutes } from "./routes/location.js";
import { registerConsentRoutes } from "./routes/consents.js";
import { registerZoneRoutes } from "./routes/zones.js";
import { registerParentalRoutes } from "./routes/parental.js";
import { registerElderRoutes } from "./routes/elder.js";
import { registerDeviceRoutes } from "./routes/devices.js";
import { initRealtime } from "./realtime.js";
import { startElderScheduler } from "./scheduler.js";
import { registerAuditRoutes } from "./routes/audit.js";
import { registerPrivacyRoutes } from "./routes/privacy.js";
import { registerProfileRoutes } from "./routes/profile.js";
import { registerContactRoutes } from "./routes/contact.js";

async function main() {
  const app = Fastify({
    // IP do cliente atras do ingress do Container Apps (registro de acesso do
    // Marco Civil + evidencia de consentimento). Sem isto `request.ip` e o IP do
    // proxy. Funcao de saltos, nao `true`: `true` confiaria no X-Forwarded-For
    // inteiro e deixaria o cliente escolher o proprio IP. (Fastify >= 5.12 nao
    // aceita mais `trustProxy: <numero>` — falha fechado — daí a funcao.)
    trustProxy: trustProxyHops(env.TRUST_PROXY_HOPS),
    logger: {
      serializers: {
        // O log padrao grava a URL INTEIRA, query string incluida: o link de
        // redefinicao de senha (?token=) e o retorno do OAuth (?code=) ficariam em
        // texto puro no Log Analytics. Redige antes de gravar.
        req(req) {
          return {
            method: req.method,
            url: redactUrl(req.url),
            hostname: req.hostname,
            remoteAddress: req.ip,
          };
        },
      },
    },
  });

  // Cabecalhos de seguranca basicos (a API serve JSON e 3 paginas HTML: reset de
  // senha, convite e resultado). `no-store` nas respostas de auth/reset evita
  // cache de token; `no-referrer` impede o token da URL de vazar por Referer.
  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
    if (request.url.startsWith("/api/v1/auth/")) reply.header("Cache-Control", "no-store");
    return payload;
  });

  // CORS_ORIGIN is a comma-separated allowlist. "*" means "any origin" and must
  // become `origin: true` (reflect the caller's origin) — NOT the string "*":
  // @fastify/cors string-compares each entry of an array against the request
  // origin, so `["*"]` matched nothing and blocked every browser request. (It
  // went unnoticed because native apps don't enforce CORS; only the web preview
  // broke.) A literal "*" is also invalid alongside `credentials: true`, which
  // reflecting the origin handles correctly.
  const allowed = env.CORS_ORIGIN.split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  await app.register(cors, {
    origin: allowed.includes("*") ? true : allowed,
    credentials: true,
  });
  await app.register(jwt, jwtPluginOptions(env.JWT_SECRET, env.JWT_ISSUER, env.JWT_AUDIENCE));

  // `{ preHandler: app.authenticate }` guard for protected routes.
  app.decorate("authenticate", async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.code(401).send({ message: "Unauthorized" });
    }
    // Conta excluida: o access token (15 min) ainda e valido criptograficamente.
    if (isRevokedUser(request.user.sub)) {
      return reply.code(401).send({ message: "Unauthorized" });
    }
  });

  // Translate domain errors (AppError) into the { message } shape the mobile
  // client reads; everything else is a 500.
  app.setErrorHandler((error: Error & { validation?: unknown }, _request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.status).send({ message: error.message, code: error.code });
    }
    if (error.validation) {
      return reply.code(400).send({ message: error.message });
    }
    // ZodError que escapou de um .parse() solto: e erro do CLIENTE, nao 500.
    if (error instanceof ZodError) {
      return reply.code(400).send({ message: "Payload inválido." });
    }
    // P2023 = id malformado (ex.: UUID vazio ou truncado num parametro de rota).
    // E erro do cliente; sem isto, todo /:id com lixo virava 500 e poluia o log.
    if ((error as { code?: unknown }).code === "P2023") {
      return reply.code(400).send({ message: "Identificador inválido." });
    }
    app.log.error(error);
    return reply.code(500).send({ message: "Erro interno do servidor." });
  });

  await app.register(registerHealthRoutes);
  // Landing publica do convite — sem prefixo, para o link ficar curto.
  await app.register(registerJoinRoutes);
  await app.register(registerAuthRoutes, { prefix: "/api/v1/auth" });
  await app.register(registerFamilyRoutes, { prefix: "/api/v1/families" });
  await app.register(registerTripsRoutes, { prefix: "/api/v1/travels" });
  await app.register(registerSosRoutes, { prefix: "/api/v1/sos" });
  await app.register(registerLocationRoutes, { prefix: "/api/v1" });
  await app.register(registerConsentRoutes, { prefix: "/api/v1" });
  await app.register(registerZoneRoutes, { prefix: "/api/v1/zones" });
  await app.register(registerParentalRoutes, { prefix: "/api/v1/parental" });
  await app.register(registerElderRoutes, { prefix: "/api/v1/elder" });
  await app.register(registerDeviceRoutes, { prefix: "/api/v1/devices" });
  await app.register(registerAuditRoutes, { prefix: "/api/v1/audit" });
  await app.register(registerPrivacyRoutes, { prefix: "/api/v1/privacy" });
  await app.register(registerProfileRoutes, { prefix: "/api/v1/profile" });
  await app.register(registerContactRoutes, { prefix: "/api/v1/contact" });

  await app.listen({ port: env.PORT, host: "0.0.0.0" });

  // Realtime (Socket.IO) shares the Fastify HTTP server. Verify the access token
  // with the same @fastify/jwt config used for HTTP routes.
  initRealtime(
    app.server,
    (token) => {
      try {
        const payload = app.jwt.verify<{ sub: string; exp?: number }>(token);
        return isRevokedUser(payload.sub) ? null : payload;
      } catch {
        return null;
      }
    },
    env.CORS_ORIGIN.split(","),
  );
  app.log.info("Realtime (Socket.IO) ready on /realtime");

  // Elder-care scheduler: medication reminders, daily check-in reminder and
  // the caregiver inactivity alert (see scheduler.ts; ELDER_SCHEDULER=off to disable).
  startElderScheduler();
  app.log.info("Elder scheduler started");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
