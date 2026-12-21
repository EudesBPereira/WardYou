import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { env } from "../env.js";
import { isRevokedUser } from "../lib/revokedUsers.js";
import { geofenceReports, geofenceTokenIssues } from "../lib/rateLimit.js";
import { signGeofenceToken, verifyGeofenceToken } from "../lib/geofenceToken.js";
import * as locationService from "../services/locationService.js";
import { reportProtectionStatus } from "../services/parentalService.js";

const recordSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  accuracyMeters: z.number().optional(),
  batteryLevel: z.number().int().optional(),
  isCharging: z.boolean().optional(),
  deviceId: z.string().uuid().optional(),
  familyId: z.string().uuid().optional(),
  /** Human-readable place ("Rua X, Bairro"), reverse-geocoded on the device —
   *  the family screens' "Último lugar" column, which had no writer until now. */
  locationLabel: z.string().max(120).optional(),
  /** Instante em que o aparelho mediu a posicao (o Android pode devolver uma leitura antiga). */
  capturedAt: z.string().datetime().optional(),
  /** K6: estado das protecoes do aparelho (a tarefa de presenca ja bate aqui). */
  protection: z
    .object({
      a11y: z.enum(["running", "granted_not_running", "not_granted", "unknown"]),
      deviceAdmin: z.boolean(),
      usageAccess: z.boolean(),
    })
    .optional(),
});

/** Posicao relatada pelo receptor nativo de geofence (so o necessario; sem `protection`/deviceId). */
const geofenceReportSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracyMeters: z.number().finite().min(0).optional(),
  batteryLevel: z.number().int().min(0).max(100).optional(),
});

/** Userid do token escopado ja verificado, por request (preHandler grava, a rota le). */
const geofenceUsers = new WeakMap<object, string>();

export async function registerLocationRoutes(app: FastifyInstance) {
  // Guard do relato nativo de geofence: so aceita o token ESCOPADO (aud
  // WardYou.Geofence + scope geofence-report). O access token normal cai aqui
  // com 401, do mesmo jeito que o escopado cai em app.authenticate.
  async function geofenceAuth(request: FastifyRequest, reply: FastifyReply) {
    const m = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? "");
    const userId = m ? verifyGeofenceToken(app, m[1].trim(), env.JWT_ISSUER) : null;
    if (!userId || isRevokedUser(userId)) return reply.code(401).send({ message: "Unauthorized" });
    // Token de 30 dias sobrevive a exclusao de conta (a lista de revogados vive so
    // em memoria): confere que a conta ainda existe e esta ativa.
    const user = await prisma.users.findFirst({ where: { Id: userId, IsActive: true }, select: { Id: true } });
    if (!user) return reply.code(401).send({ message: "Unauthorized" });
    geofenceUsers.set(request, userId);
  }

  // POST /api/v1/locations/geofence-token — emite o token escopado que o receptor
  // nativo de geofence usa para reportar a posicao sem o JS. Exige o login normal.
  app.post("/locations/geofence-token", { preHandler: app.authenticate }, async (request) => {
    const userId = request.user.sub;
    geofenceTokenIssues.assertAllowed(userId);
    geofenceTokenIssues.hit(userId);
    return signGeofenceToken(app, userId, env.JWT_ISSUER);
  });

  // POST /api/v1/locations/geofence-report — o receptor nativo de geofence reporta
  // a posicao fresca de uma transicao. Passa pelo MESMO recordLocation do
  // POST /locations: e ele que aplica o dentro/fora com histerese
  // (lib/zoneRules.ts) e gera o aviso de chegada/saida.
  app.post("/locations/geofence-report", { preHandler: geofenceAuth }, async (request, reply) => {
    const parsed = geofenceReportSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: "Payload de localização inválido." });
    const userId = geofenceUsers.get(request)!;
    geofenceReports.assertAllowed(userId);
    geofenceReports.hit(userId);
    const result = await locationService.recordLocation(userId, parsed.data);
    return reply.code(201).send({ id: result.id, zoneTransitions: result.zoneTransitions });
  });

  // POST /api/v1/locations — report the caller's current position.
  app.post("/locations", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = recordSchema.safeParse(request.body);
    if (!parsed.success) {
      const protectionBad = parsed.error.issues.some((i) => i.path[0] === "protection");
      return reply.code(400).send(
        protectionBad
          ? { message: "Status de proteção inválido.", code: "INVALID_PROTECTION_STATUS" }
          : { message: "Payload de localização inválido." },
      );
    }
    const { protection, ...location } = parsed.data;
    const result = await locationService.recordLocation(request.user.sub, location);
    // Depois de gravar a posicao e sem esperar: o aviso aos responsaveis nunca
    // atrasa nem derruba o registro (reportProtectionStatus ja e melhor-esforco).
    if (protection) void reportProtectionStatus(request.user.sub, location.deviceId ?? null, protection);
    return reply.code(201).send(result);
  });
}
