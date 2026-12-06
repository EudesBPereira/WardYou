import type { FastifyInstance } from "fastify";
import { z } from "zod";
import * as consentService from "../services/consentService.js";
import { DISCLOSURE_KINDS } from "../lib/consentTypes.js";

const acceptSchema = z.object({
  version: z.string().min(1),
  allowedFromHour: z.number().int().min(0).max(23).optional(),
  allowedToHour: z.number().int().min(0).max(23).optional(),
});
const grantSchema = acceptSchema.extend({ type: z.string().min(1) });
const lateTermsSchema = z.object({
  acceptedTermsVersion: z.string().trim().min(1).max(32),
  birthYear: z.number().int().min(1900),
});
const disclosureSchema = z.object({ kind: z.enum(DISCLOSURE_KINDS), version: z.number().int().min(1).max(999) });

export async function registerConsentRoutes(app: FastifyInstance) {
  // GET /api/v1/consents — the caller's own consents.
  app.get("/consents", { preHandler: app.authenticate }, async (request) =>
    consentService.getMyConsents(request.user.sub),
  );

  // POST /api/v1/consents/disclosures — aceite de divulgacao em destaque (E2).
  // Registrada ANTES de /consents/:type/accept para nao ser capturada pelo parametro.
  app.post("/consents/disclosures", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = disclosureSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ message: "Divulgação inválida." });
    const row = await consentService.recordDisclosure(request.user.sub, parsed.data.kind, parsed.data.version, request.ip);
    return reply.code(201).send(row);
  });

  // POST /api/v1/consents/registration — Termos + idade de quem entrou pelo
  // Google (a conta nasce no primeiro login, sem o formulario de cadastro).
  // Tambem ANTES de /consents/:type/accept.
  app.post("/consents/registration", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = lateTermsSchema.safeParse(request.body ?? {});
    if (!parsed.success || parsed.data.birthYear > new Date().getUTCFullYear()) {
      return reply.code(400).send({ message: "Aceite inválido.", code: "INVALID_TERMS_ACCEPTANCE" });
    }
    const r = await consentService.acceptTermsAfterSignup(
      request.user.sub,
      { termsVersion: parsed.data.acceptedTermsVersion, birthYear: parsed.data.birthYear },
      request.ip,
    );
    return reply.code(r.recorded ? 201 : 200).send({ isMinor: r.isMinor });
  });

  // POST /api/v1/consents/:type/accept — grant a user-level consent.
  app.post<{ Params: { type: string } }>(
    "/consents/:type/accept",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const parsed = acceptSchema.safeParse(request.body ?? {});
      if (!parsed.success) return reply.code(400).send({ message: "Payload de consentimento inválido." });
      return consentService.accept(request.user.sub, request.params.type, parsed.data, request.ip);
    },
  );

  // POST /api/v1/consents/:type/revoke — revoke a user-level consent.
  app.post<{ Params: { type: string } }>(
    "/consents/:type/revoke",
    { preHandler: app.authenticate },
    async (request) => consentService.revoke(request.user.sub, request.params.type),
  );

  // GET /api/v1/families/:id/consents — consents granted within a family.
  app.get<{ Params: { id: string } }>(
    "/families/:id/consents",
    { preHandler: app.authenticate },
    async (request) => consentService.getFamilyConsents(request.user.sub, request.params.id),
  );

  // POST /api/v1/families/:id/members/:userId/consent — grant a family consent (admin/guardian).
  app.post<{ Params: { id: string; userId: string } }>(
    "/families/:id/members/:userId/consent",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const parsed = grantSchema.safeParse(request.body ?? {});
      if (!parsed.success) return reply.code(400).send({ message: "Payload de consentimento inválido." });
      return consentService.grantFamilyConsent(
        request.user.sub,
        request.params.id,
        request.params.userId,
        parsed.data,
        request.ip,
      );
    },
  );

  // POST /api/v1/families/:id/members/:userId/consent/:type/revoke — revoke a family
  // consent (admin: any; guardian: only the ones they granted).
  app.post<{ Params: { id: string; userId: string; type: string } }>(
    "/families/:id/members/:userId/consent/:type/revoke",
    { preHandler: app.authenticate },
    async (request) =>
      consentService.revokeFamilyConsent(
        request.user.sub,
        request.params.id,
        request.params.userId,
        request.params.type,
      ),
  );
}
