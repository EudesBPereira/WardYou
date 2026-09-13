import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getMyProfile, updateMyAvatar } from "../services/profileService.js";
import { expireOverdueSos } from "./sos.js";

const avatarSchema = z.object({ avatarUrl: z.string().max(400_000).nullable() });

export async function registerProfileRoutes(app: FastifyInstance) {
  // GET /api/v1/profile/me — who am I + which app experience to render.
  app.get("/me", { preHandler: app.authenticate }, async (request) => {
    // Ancora da varredura de SOS vencido. Nao tem relacao com perfil: e o
    // ponto mais batido do app autenticado (toda abertura passa por aqui), e a
    // varredura precisa de ALGUEM chamando, ja que min-replicas 0 nao deixa
    // scheduler de pe. Throttled (1x/min por processo) e best-effort -- o
    // perfil nunca pode falhar por causa disto.
    void expireOverdueSos({ throttle: true }).catch(() => {});
    return getMyProfile(request.user.sub);
  });

  // PUT /api/v1/profile/me/avatar — set/clear the caller's profile photo.
  app.put("/me/avatar", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = avatarSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: "Payload de avatar inválido." });
    return reply.send(await updateMyAvatar(request.user.sub, parsed.data.avatarUrl));
  });
}
