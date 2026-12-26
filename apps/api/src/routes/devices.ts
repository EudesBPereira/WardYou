import type { FastifyInstance } from "fastify";
import { z } from "zod";
import * as devices from "../services/deviceService.js";
import * as ring from "../services/ringService.js";
import { RING_ACK_RESULTS } from "../lib/ringRules.js";

const createSchema = z.object({
  deviceName: z.string().min(1),
  platform: z.string().min(1),
  sharePreciseLocation: z.boolean().optional(),
});
const updateSchema = z.object({
  deviceName: z.string().min(1),
  sharePreciseLocation: z.boolean(),
  isActive: z.boolean(),
});
const pushTokenSchema = z.object({
  deviceId: z.string().uuid(),
  pushToken: z.string().min(1),
  pushLanguage: z.string().max(32).optional(),
  // IANA do aparelho (Intl). Invalido nao derruba o registro do push: so e ignorado.
  timeZone: z.string().max(64).optional(),
});
const localeSchema = pushTokenSchema.omit({ pushToken: true });
const ringAckSchema = z.object({ result: z.enum(RING_ACK_RESULTS) });
const locationSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  accuracyMeters: z.number().optional(),
  batteryLevel: z.number().int().optional(),
  isCharging: z.boolean().optional(),
});

export async function registerDeviceRoutes(app: FastifyInstance) {
  const auth = { preHandler: app.authenticate };

  app.get("/", auth, async (req) => devices.getMyDevices(req.user.sub));

  app.post("/", auth, async (req, reply) => {
    const p = createSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ message: "Payload de dispositivo inválido." });
    return reply.code(201).send(await devices.createDevice(req.user.sub, p.data));
  });

  // PUT /api/v1/devices/push-token — update a device's push token.
  app.put("/push-token", auth, async (req, reply) => {
    const p = pushTokenSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ message: "Payload de push token inválido." });
    await devices.updatePushToken(req.user.sub, p.data.deviceId, p.data.pushToken, p.data.pushLanguage, p.data.timeZone);
    return reply.code(204).send();
  });

  // PUT /api/v1/devices/locale — language and timezone WITHOUT a push token. Someone
  // who refuses notifications still has limits, tasks and medication times in
  // their own timezone (they used to be computed in the server's default zone).
  app.put("/locale", auth, async (req, reply) => {
    const p = localeSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ message: "Payload de idioma inválido.", code: "INVALID_LOCALE" });
    await devices.updateDeviceLocale(req.user.sub, p.data.deviceId, p.data.pushLanguage, p.data.timeZone);
    return reply.code(204).send();
  });

  // POST /api/v1/devices/ring/:ringId/ack — o aparelho tocado confirma o resultado
  // do "Sinal Alto" (playing | silenced | failed | expired | dismissed). Static
  // prefix "ring", so it never collides with the "/:id" param routes.
  app.post<{ Params: { ringId: string } }>("/ring/:ringId/ack", auth, async (req, reply) => {
    const p = ringAckSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ message: "Resultado de toque inválido." });
    return ring.ackRing(req.user.sub, req.params.ringId, p.data.result);
  });

  app.put<{ Params: { id: string } }>("/:id", auth, async (req, reply) => {
    const p = updateSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ message: "Payload de dispositivo inválido." });
    return devices.updateDevice(req.user.sub, req.params.id, p.data);
  });

  app.delete<{ Params: { id: string } }>("/:id", auth, async (req, reply) => {
    await devices.deleteDevice(req.user.sub, req.params.id);
    return reply.code(204).send();
  });

  app.post<{ Params: { id: string } }>("/:id/location", auth, async (req, reply) => {
    const p = locationSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ message: "Payload de localização inválido." });
    return reply.code(201).send(await devices.addDeviceLocation(req.user.sub, req.params.id, p.data));
  });

  app.get<{ Params: { id: string } }>("/:id/location-history", auth, async (req) =>
    devices.getLocationHistory(req.user.sub, req.params.id),
  );
}
