import type { FastifyInstance } from "fastify";
import { z } from "zod";
import * as privacy from "../services/privacyService.js";
import { deleteChildAccount, deleteOwnAccount } from "../services/accountDeletionService.js";

const deleteBodySchema = z.object({ password: z.string().max(200).optional() }).nullish();

export async function registerPrivacyRoutes(app: FastifyInstance) {
  const auth = { preHandler: app.authenticate };

  // Cliente que manda `Content-Type: application/json` num DELETE sem corpo (conta
  // so-Google nao tem senha para enviar) levaria 400 do parser padrao do Fastify.
  // Encapsulado: vale so para as rotas de /privacy.
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    const text = typeof body === "string" ? body : body.toString("utf8");
    if (text.trim() === "") return done(null, undefined);
    try {
      done(null, JSON.parse(text));
    } catch {
      done(Object.assign(new Error("JSON inválido."), { statusCode: 400 }), undefined);
    }
  });

  app.get("/summary", auth, async (req) => privacy.getSummary(req.user.sub));
  app.post("/export", auth, async (req) => privacy.exportData(req.user.sub));
  // Legado: so registra o pedido (NAO exclui). O app usa DELETE /account.
  app.post("/delete-account-request", auth, async (req) => privacy.requestAccountDeletion(req.user.sub));
  app.post("/revoke-all-consents", auth, async (req) => privacy.revokeAllConsents(req.user.sub));

  // K4 — exclusao REAL da propria conta. Senha obrigatoria para conta com senha.
  app.delete("/account", auth, async (req, reply) => {
    const body = deleteBodySchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ message: "Payload inválido." });
    await deleteOwnAccount(req.user.sub, body.data?.password || undefined);
    return reply.code(204).send();
  });

  // K4 — o responsavel exclui a conta de uma crianca dele.
  app.delete<{ Params: { childUserId: string } }>("/account/:childUserId", auth, async (req, reply) => {
    const id = z.string().uuid().safeParse(req.params.childUserId);
    if (!id.success) return reply.code(400).send({ message: "Identificador inválido." });
    await deleteChildAccount(req.user.sub, id.data);
    return reply.code(204).send();
  });
}
