import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { clientAccess, KeyedThrottle, splitIpAndPort, trustProxyHops } from "./clientAccess.js";
import { isRevokedUser, revokeUserSessions } from "./revokedUsers.js";
import { isRetentionDue, retentionCutoffs } from "../services/retentionService.js";
import { buildSosPushData, buildSosRealtimePayload } from "../routes/sos.js";

test("splitIpAndPort", () => {
  assert.deepEqual(splitIpAndPort("203.0.113.9"), { ip: "203.0.113.9", port: null });
  assert.deepEqual(splitIpAndPort("203.0.113.9:51234"), { ip: "203.0.113.9", port: 51234 });
  assert.deepEqual(splitIpAndPort("[2001:db8::1]:443"), { ip: "2001:db8::1", port: 443 });
  assert.deepEqual(splitIpAndPort("2001:db8::1"), { ip: "2001:db8::1", port: null });
  assert.deepEqual(splitIpAndPort("1.2.3.4:99999"), { ip: "1.2.3.4", port: null });
});

async function ipSeenBy(hops: number, remoteAddress: string, xff?: string) {
  const app = Fastify({ trustProxy: trustProxyHops(hops) });
  app.get("/", async (req) => ({ ip: req.ip, access: clientAccess(req) }));
  const res = await app.inject({ method: "GET", url: "/", remoteAddress, headers: xff ? { "x-forwarded-for": xff } : {} });
  await app.close();
  return res.json() as { ip: string; access: { ip: string; port: number | null; forwardedFor: string | null } };
}

test("trustProxy 1 salto: o IP e o que o proxy anexou, nao o que o cliente escreveu", async () => {
  // O cliente forja "6.6.6.6"; o ingress (10.0.0.5) anexa o IP real 203.0.113.9.
  const r = await ipSeenBy(1, "10.0.0.5", "6.6.6.6, 203.0.113.9");
  assert.equal(r.ip, "203.0.113.9");
  assert.equal(r.access.ip, "203.0.113.9");
  assert.equal(r.access.forwardedFor, "6.6.6.6, 203.0.113.9");
});

test("trustProxy 1 salto sem X-Forwarded-For: usa o par do socket", async () => {
  assert.equal((await ipSeenBy(1, "198.51.100.7")).ip, "198.51.100.7");
});

test("trustProxy 0: ignora o cabecalho por completo", async () => {
  assert.equal((await ipSeenBy(0, "198.51.100.7", "6.6.6.6")).ip, "198.51.100.7");
});

test("trustProxy 2 saltos (Front Door + ingress)", async () => {
  assert.equal((await ipSeenBy(2, "10.0.0.5", "6.6.6.6, 203.0.113.9, 147.243.1.1")).ip, "203.0.113.9");
});

test("porta vem so quando o proxy a anexa como ip:porta", async () => {
  const r = await ipSeenBy(1, "10.0.0.5", "203.0.113.9:51234");
  // Fastify entrega o IP sem a porta; clientAccess a recupera da ultima entrada.
  assert.equal(r.access.ip, "203.0.113.9");
  assert.equal(r.access.port, 51234);
});

test("KeyedThrottle: 1 por janela por chave", () => {
  let t = 0;
  const th = new KeyedThrottle(1000, () => t);
  assert.equal(th.allow("a"), true);
  assert.equal(th.allow("a"), false);
  assert.equal(th.allow("b"), true);
  t = 1000;
  assert.equal(th.allow("a"), true);
});

test("sessoes revogadas expiram pela TTL", () => {
  revokeUserSessions("u1", 1_000);
  assert.equal(isRevokedUser("u1", 2_000), true);
  assert.equal(isRevokedUser("u2", 2_000), false);
  assert.equal(isRevokedUser("u1", 1_000 + 61 * 60_000), false);
  assert.equal(isRevokedUser(undefined), false);
});

test("retencao: cortes de 30 dias / 12 meses / 90 dias e gatilho de 23 h", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const c = retentionCutoffs(now);
  assert.equal(c.locationEvents.toISOString(), "2026-11-06T12:00:00.000Z");
  assert.equal(c.audit.toISOString(), "2025-12-06T12:00:00.000Z");
  assert.equal(c.usage.toISOString(), "2026-09-07T12:00:00.000Z");

  const start = 1_800_000_000_000; // "agora" do boot; lastRunAt comeca em 0 (nunca rodou)
  assert.equal(isRetentionDue(start + 60_000, 0, start), false); // ainda no atraso de boot
  assert.equal(isRetentionDue(start + 3 * 60_000, 0, start), true); // 1a rodada depois do boot
  const ran = start + 3 * 60_000;
  assert.equal(isRetentionDue(ran + 22 * 3_600_000, ran, start), false);
  assert.equal(isRetentionDue(ran + 23 * 3_600_000, ran, start), true);
});

test("SOS recebido: payload traz posicao, horario, bateria e nome; telefone so no realtime", () => {
  const input = {
    sosId: "s1",
    familyId: "f1",
    triggeredByUserId: "u1",
    triggeredByName: "Ana",
    triggeredByPhone: "+5511999990000",
    latitude: -23.5,
    longitude: -46.6,
    triggeredAt: "2026-12-06T12:00:00.000Z",
    batteryLevel: 18,
  };
  const push = buildSosPushData(input);
  assert.equal(push.type, "sos");
  assert.equal(push.latitude, "-23.5");
  assert.equal(push.batteryLevel, "18");
  assert.equal(push.triggeredByName, "Ana");
  assert.equal(push.triggeredAt, input.triggeredAt);
  assert.ok(!Object.values(push).some((v) => v.includes("999990000")), "telefone nao vai no push");
  for (const v of Object.values(push)) assert.equal(typeof v, "string");

  const rt = buildSosRealtimePayload(input);
  assert.equal(rt.triggeredByPhone, "+5511999990000");
  assert.equal(rt.batteryLevel, 18);
  assert.equal(rt.id, "s1");

  const noLoc = buildSosPushData({ ...input, latitude: null, longitude: null, batteryLevel: null, familyId: null });
  assert.ok(!("latitude" in noLoc) && !("batteryLevel" in noLoc) && !("familyId" in noLoc));
});

test("networkKey: IPv4 inteiro, IPv6 pelo /64, IPv4 mapeado volta a IPv4", async () => {
  const { networkKey } = await import("./clientAccess.js");
  assert.equal(networkKey("187.58.10.20"), "187.58.10.20");
  assert.equal(networkKey("187.58.10.20:5555"), "187.58.10.20");
  assert.equal(networkKey("::ffff:187.58.10.20"), "187.58.10.20");
  // Dois enderecos do mesmo assinante caem na mesma chave.
  assert.equal(networkKey("2804:14c:65a1:4c00:1111:2222:3333:4444"), "2804:14c:65a1:4c00::/64");
  assert.equal(networkKey("2804:14c:65a1:4c00::9"), "2804:14c:65a1:4c00::/64");
  assert.equal(networkKey("2804:014c:65a1:4c00::9"), "2804:14c:65a1:4c00::/64");
  assert.equal(networkKey("[2804:14c::1]:443"), "2804:14c:0:0::/64");
  assert.notEqual(networkKey("2804:14c:65a1:4c01::9"), networkKey("2804:14c:65a1:4c00::9"));
});
