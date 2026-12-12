import type { FastifyInstance } from "fastify";
import { isPushConfigured } from "../lib/fcm.js";
import { isApnsConfigured } from "../lib/apns.js";
import { prisma } from "../db.js";

export async function registerHealthRoutes(app: FastifyInstance) {
  // `push` responde a pergunta que nao dava para responder de fora: a API tem
  // credencial de FCM valida? Sem ela, `sendPush` vira no-op SILENCIOSO — SOS,
  // alertas de zona e pedidos de liberacao simplesmente nao chegam, sem erro
  // em lugar nenhum. Num app de seguranca, "push desligado" precisa ser um
  // estado observavel, nao uma descoberta em campo.
  app.get("/health", async () => ({
    status: "ok",
    service: "wardyou-api",
    // `push` = FCM (Android); mantido por compatibilidade com quem ja le o campo.
    push: isPushConfigured() ? "configured" : "disabled",
    // Por provedor: iOS so recebe push se o APNs estiver configurado.
    pushProviders: {
      fcm: isPushConfigured() ? "configured" : "disabled",
      apns: isApnsConfigured() ? "configured" : "disabled",
    },
  }));
  app.get("/api/v1/health", async () => ({ status: "ok" }));

  // Readiness: /health so diz que o processo responde. Uma replica sem banco
  // (senha rotacionada, firewall, Postgres fora) responde /health 200 e devolve
  // 500 em tudo -- o balanceador continuava mandando trafego para ela. /ready
  // so fica 200 quando o banco responde, com prazo curto para nao pendurar a
  // sonda. Liveness continua em /health: banco fora NAO deve reiniciar a API.
  app.get("/ready", async (_request, reply) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("db timeout")), 3000); }),
      ]);
      return { status: "ready" };
    } catch {
      return reply.code(503).send({ status: "unavailable", db: "unreachable" });
    } finally {
      if (timer) clearTimeout(timer);
    }
  });
}
