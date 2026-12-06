import type { FastifyInstance } from "fastify";
import { AppError } from "../lib/errors.js";
import * as contact from "../services/contactService.js";

/**
 * Formulario de contato do site (wardyou.com). Publico, sem JWT.
 * O site precisa estar em CORS_ORIGIN (ex.: https://wardyou.com,https://www.wardyou.com)
 * — ver apps/website/README.md.
 */
export async function registerContactRoutes(app: FastifyInstance) {
  // 32 KiB cobre 5000 caracteres de mensagem mesmo no pior caso de UTF-8
  // (4 bytes cada) + os outros campos; acima disso e abuso, nem chega ao Zod.
  app.post("/", {
    bodyLimit: 32 * 1024,
    // O handler global transforma qualquer erro que nao seja AppError em 500.
    // Aqui os erros do cliente (corpo grande demais = 413, JSON invalido = 400,
    // content-type errado = 415) precisam continuar 4xx: nao sao falha do servidor.
    errorHandler: (error: Error & { statusCode?: number; code?: string }, _request, reply) => {
      if (error instanceof AppError) {
        return reply.code(error.status).send({ message: error.message, code: error.code });
      }
      const status = error.statusCode ?? 500;
      if (status >= 400 && status < 500) {
        return reply.code(status).send({ message: "Formulario de contato invalido.", code: error.code ?? "InvalidContact" });
      }
      reply.log.error(error);
      return reply.code(500).send({ message: "Erro interno do servidor." });
    },
  }, async (request, reply) => {
    const parsed = contact.contactSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ message: "Formulario de contato invalido.", code: "InvalidContact" });
    }
    const ip = contact.clientIp(request.headers["x-forwarded-for"], request.ip);
    const result = await contact.submitContact(parsed.data, ip);
    return reply.code(202).send(result);
  });
}
