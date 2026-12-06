import type { FastifyInstance } from "fastify";
import { z } from "zod";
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
  /** K6: estado das protecoes do aparelho (a tarefa de presenca ja bate aqui). */
  protection: z
    .object({
      a11y: z.enum(["running", "granted_not_running", "not_granted", "unknown"]),
      deviceAdmin: z.boolean(),
      usageAccess: z.boolean(),
    })
    .optional(),
});

export async function registerLocationRoutes(app: FastifyInstance) {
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
