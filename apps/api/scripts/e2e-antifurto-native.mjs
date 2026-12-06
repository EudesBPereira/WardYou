// e2e do caminho do SERVICO NATIVO do antifurto (SOS sem o JS do app) contra uma
// API real com Postgres real: token escopado, isolamento de audience, disparo,
// deduplicacao, posicao do SOS e rate limit.
//
//   E2E_BASE=http://127.0.0.1:3001 node scripts/e2e-antifurto-native.mjs
//
// Usuarios com e-mail wardyou-e2e-antifurto-*@test.local (cleanup-e2e-users.mjs).
import { io } from "socket.io-client";

const BASE = process.env.E2E_BASE ?? "http://127.0.0.1:3000";
const STAMP = Date.now();
const PASSWORD = "E2e!Antifurto12345";
const results = [];

function check(name, cond, extra = "") {
  results.push({ name, ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? " — " + extra : ""}`);
}

async function api(path, { method = "GET", token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

async function registerAndLogin(tag) {
  const email = `wardyou-e2e-antifurto-${tag}-${STAMP}@test.local`;
  const reg = await api("/api/v1/auth/register", {
    method: "POST",
    body: { fullName: `Antifurto ${tag}`, email, password: PASSWORD, confirmPassword: PASSWORD, acceptedTermsVersion: "2026-12-06", birthYear: 1985 },
  });
  if (reg.status !== 200 && reg.status !== 201) throw new Error(`register ${tag}: ${reg.status} ${JSON.stringify(reg.json)}`);
  return { userId: reg.json.userId, token: reg.json.accessToken };
}

const admin = await registerAndLogin("admin");
const victim = await registerAndLogin("victim");

// Familia: admin cria, "victim" entra e e aprovado (o outro adulto que recebe o SOS e o admin).
const fam = await api("/api/v1/families", { method: "POST", token: admin.token, body: { name: "Antifurto Família" } });
check("cria familia", fam.status === 200 || fam.status === 201);
const familyId = fam.json.id;
await api("/api/v1/families/join", { method: "POST", token: victim.token, body: { inviteCode: fam.json.inviteCode } });
const members = (await api("/api/v1/families/members", { token: admin.token })).json;
const row = members.find((m) => m.userId === victim.userId);
const appr = await api(`/api/v1/families/${familyId}/members/${row.id}/approve`, { method: "POST", token: admin.token, body: { role: "member" } });
check("aprova o segundo adulto", appr.status === 200);

// --- 1. Emissao do token escopado
const noAuthToken = await api("/api/v1/sos/antifurto/token", { method: "POST" });
check("emitir token sem login → 401", noAuthToken.status === 401, `status=${noAuthToken.status}`);
const issued = await api("/api/v1/sos/antifurto/token", { method: "POST", token: victim.token });
const af = issued.json?.token;
check("token emitido: 200 { token, expiresAt }", issued.status === 200 && typeof af === "string" && af.split(".").length === 3 && !Number.isNaN(Date.parse(issued.json?.expiresAt)), `status=${issued.status}`);
const days = (Date.parse(issued.json?.expiresAt) - Date.now()) / 86_400_000;
check("expiresAt ~ 30 dias", days > 29.9 && days < 30.1, days.toFixed(2));
const claims = JSON.parse(Buffer.from(af.split(".")[1], "base64url").toString());
check("claims: aud WardYou.Antifurto, scope antifurto-trigger, sub = usuario, exp presente",
  claims.aud === "WardYou.Antifurto" && claims.scope === "antifurto-trigger" && claims.sub === victim.userId && typeof claims.exp === "number", JSON.stringify({ aud: claims.aud, scope: claims.scope }));

// --- 2. Isolamento: cada token so vale no seu lado
const meWithAf = await api("/api/v1/profile/me", { token: af });
check("token antifurto REJEITADO no GET /profile/me → 401", meWithAf.status === 401, `status=${meWithAf.status}`);
const incomingWithAf = await api("/api/v1/sos/incoming", { token: af });
check("token antifurto REJEITADO no GET /sos/incoming → 401", incomingWithAf.status === 401, `status=${incomingWithAf.status}`);
const reissueWithAf = await api("/api/v1/sos/antifurto/token", { method: "POST", token: af });
check("token antifurto NAO emite outro token (renovar exige login) → 401", reissueWithAf.status === 401, `status=${reissueWithAf.status}`);
const trigWithAccess = await api("/api/v1/sos/antifurto/trigger", { method: "POST", token: victim.token, body: { at: Date.now() } });
check("access token normal REJEITADO no /antifurto/trigger → 401", trigWithAccess.status === 401, `status=${trigWithAccess.status}`);
const locWithAccess = await api("/api/v1/sos/antifurto/location", { method: "POST", token: victim.token, body: { sosId: crypto.randomUUID(), latitude: 1, longitude: 1, at: Date.now() } });
check("access token normal REJEITADO no /antifurto/location → 401", locWithAccess.status === 401, `status=${locWithAccess.status}`);
const trigNoToken = await api("/api/v1/sos/antifurto/trigger", { method: "POST", body: { at: Date.now() } });
check("trigger sem token → 401", trigNoToken.status === 401, `status=${trigNoToken.status}`);
const trigGarbage = await api("/api/v1/sos/antifurto/trigger", { method: "POST", token: "lixo.lixo.lixo", body: { at: Date.now() } });
check("trigger com token lixo → 401", trigGarbage.status === 401, `status=${trigGarbage.status}`);
const locNoToken = await api("/api/v1/sos/antifurto/location", { method: "POST", body: { sosId: crypto.randomUUID(), latitude: 1, longitude: 1, at: Date.now() } });
check("location sem token → 401", locNoToken.status === 401, `status=${locNoToken.status}`);

// O socket do app usa o mesmo verify: o token escopado nao pode abrir o realtime.
const rejectedSock = io(BASE, { path: "/realtime", auth: { token: af }, transports: ["websocket"], reconnection: false });
const sockOutcome = await new Promise((res) => {
  rejectedSock.on("connect", () => res("connected"));
  rejectedSock.on("connect_error", () => res("rejected"));
  setTimeout(() => res("timeout"), 8000);
});
rejectedSock.close();
check("token antifurto REJEITADO no handshake do realtime", sockOutcome === "rejected", sockOutcome);

// Admin escuta o realtime para ver o que a familia recebe.
const adminSock = io(BASE, { path: "/realtime", auth: { token: admin.token }, transports: ["websocket"], reconnection: false });
await new Promise((res) => { adminSock.on("connect", res); setTimeout(res, 10000); });
const events = [];
for (const ev of ["SosTriggered", "SosUpdated", "LocationUpdated"]) adminSock.on(ev, (p) => events.push({ ev, p }));

// --- 3. Disparo (sem posicao: o aparelho ainda nao tinha fix)
const t1 = await api("/api/v1/sos/antifurto/trigger", { method: "POST", token: af, body: { at: Date.now(), batteryLevel: 73 } });
const sosId = t1.json?.sosId;
check("trigger cria o SOS → 201 { sosId }", t1.status === 201 && !!sosId && t1.json?.deduplicated === undefined, `${t1.status} ${JSON.stringify(t1.json)}`);
let incoming = (await api("/api/v1/sos/incoming", { token: admin.token })).json ?? [];
let inc = incoming.find((s) => s.id === sosId);
check("SOS aparece em /sos/incoming do outro adulto, sem posicao", !!inc && inc.latitude == null && inc.triggeredByUserId === victim.userId, JSON.stringify(inc ?? null).slice(0, 160));
await new Promise((r) => setTimeout(r, 800));
const gotTriggered = events.find((e) => e.ev === "SosTriggered" && e.p?.id === sosId);
check("a familia recebe o SosTriggered em tempo real", !!gotTriggered, JSON.stringify(events.map((e) => e.ev)));
// Sem ponto de posicao o servidor nao persiste a bateria (mesmo comportamento do POST /sos); ela viaja no evento.
check("...com a bateria informada no evento", gotTriggered?.p?.batteryLevel === 73, String(gotTriggered?.p?.batteryLevel));

const t2 = await api("/api/v1/sos/antifurto/trigger", { method: "POST", token: af, body: { at: Date.now() } });
check("segundo trigger deduplica → 200 { sosId, deduplicated: true }", t2.status === 200 && t2.json?.sosId === sosId && t2.json?.deduplicated === true, `${t2.status} ${JSON.stringify(t2.json)}`);
incoming = (await api("/api/v1/sos/incoming", { token: admin.token })).json ?? [];
check("...e a familia continua vendo UM SOS so", incoming.filter((s) => s.triggeredByUserId === victim.userId).length === 1);

// --- 4. Posicao do SOS
// SOS alheio: o do admin (criado pelo caminho normal) nao pode receber ponto da vitima.
const adminSos = await api("/api/v1/sos", { method: "POST", token: admin.token, body: { familyId, sendLocation: false } });
const adminSosId = adminSos.json?.id;
const locOther = await api("/api/v1/sos/antifurto/location", { method: "POST", token: af, body: { sosId: adminSosId, latitude: -23.5, longitude: -46.6, at: Date.now() } });
check("location com sosId de OUTRO usuario → 404", locOther.status === 404, `status=${locOther.status}`);
const locRandom = await api("/api/v1/sos/antifurto/location", { method: "POST", token: af, body: { sosId: crypto.randomUUID(), latitude: -23.5, longitude: -46.6, at: Date.now() } });
check("location com sosId inexistente → 404", locRandom.status === 404, `status=${locRandom.status}`);
const locBad = await api("/api/v1/sos/antifurto/location", { method: "POST", token: af, body: { sosId, latitude: 999, longitude: -46.6, at: Date.now() } });
check("location com coordenada invalida → 400", locBad.status === 400, `status=${locBad.status}`);

events.length = 0;
const loc1 = await api("/api/v1/sos/antifurto/location", { method: "POST", token: af, body: { sosId, latitude: -23.5505, longitude: -46.6333, accuracy: 12, at: Date.now() } });
check("location valido → 204", loc1.status === 204, `status=${loc1.status}`);
incoming = (await api("/api/v1/sos/incoming", { token: admin.token })).json ?? [];
inc = incoming.find((s) => s.id === sosId);
check("a posicao aparece no SOS que a familia ve", inc && Math.abs(inc.latitude - -23.5505) < 1e-6 && Math.abs(inc.longitude - -46.6333) < 1e-6, JSON.stringify({ lat: inc?.latitude, lon: inc?.longitude }));
await new Promise((r) => setTimeout(r, 800));
check("a familia recebe LocationUpdated e SosUpdated em tempo real", events.some((e) => e.ev === "LocationUpdated") && events.some((e) => e.ev === "SosUpdated" && e.p?.id === sosId), JSON.stringify(events.map((e) => e.ev)));

const loc2 = await api("/api/v1/sos/antifurto/location", { method: "POST", token: af, body: { sosId, latitude: -23.56, longitude: -46.64, at: Date.now() } });
check("segundo ponto em < 10 s → 429 (sem gravar)", loc2.status === 429, `status=${loc2.status}`);
const sosLoc = (await api("/api/v1/sos/active", { token: victim.token })).json?.find((s) => s.id === sosId);
check("...e o SOS segue com o primeiro ponto", Math.abs(sosLoc?.latitude - -23.5505) < 1e-6, String(sosLoc?.latitude));

// --- 5. SOS fechado → 409
await api(`/api/v1/sos/${sosId}/close`, { method: "PUT", token: victim.token });
const locClosed = await api("/api/v1/sos/antifurto/location", { method: "POST", token: af, body: { sosId, latitude: -23.5505, longitude: -46.6333, at: Date.now() } });
check("location em SOS encerrado → 409", locClosed.status === 409, `status=${locClosed.status}`);

// --- 6. Novo disparo, agora com posicao e familia resolvida pelo servidor
const t3 = await api("/api/v1/sos/antifurto/trigger", { method: "POST", token: af, body: { at: Date.now(), latitude: -22.9, longitude: -43.2, accuracy: 8, batteryLevel: 55 } });
check("novo trigger apos encerrar → 201", t3.status === 201 && t3.json?.sosId && t3.json.sosId !== sosId, `${t3.status}`);
incoming = (await api("/api/v1/sos/incoming", { token: admin.token })).json ?? [];
inc = incoming.find((s) => s.id === t3.json?.sosId);
check("SOS com posicao e bateria chega a familia (familyId resolvido no servidor)", inc && Math.abs(inc.latitude - -22.9) < 1e-6 && inc.batteryLevel === 55, JSON.stringify(inc ?? null).slice(0, 200));

// Coordenada absurda nao derruba o pedido de socorro: o SOS sai sem posicao.
await api(`/api/v1/sos/${t3.json?.sosId}/close`, { method: "PUT", token: victim.token });
const t4 = await api("/api/v1/sos/antifurto/trigger", { method: "POST", token: af, body: { at: Date.now(), latitude: 999, longitude: 999 } });
check("coordenada fora da faixa NAO recusa o SOS (sai sem posicao) → 201", t4.status === 201, `status=${t4.status}`);
await api(`/api/v1/sos/${t4.json?.sosId}/close`, { method: "PUT", token: victim.token });

// --- 7. Payload invalido
const t5 = await api("/api/v1/sos/antifurto/trigger", { method: "POST", token: af, body: { latitude: 1 } });
check("trigger sem `at` → 400", t5.status === 400, `status=${t5.status}`);

// --- 8. Auditoria com a origem
const actions = (await api("/api/v1/audit/actions?pageSize=50", { token: victim.token })).json;
const list = Array.isArray(actions) ? actions : actions?.items ?? actions?.data ?? [];
check("auditoria registra source=antifurto-native e `at`", list.some((a) => a.action === "SosTriggered" && a.metadata?.source === "antifurto-native" && typeof a.metadata?.at === "number"), `${list.length} linhas`);
check("auditoria registra a emissao do token", list.some((a) => a.action === "AntifurtoTokenIssued"));

// --- 9. Rate limit do trigger (6/min por usuario). Ja foram 5 (t1,t2,t3,t4,t5 so conta se passou a validacao: t5 deu 400 antes do limite).
let limited = null;
for (let i = 0; i < 6 && !limited; i++) {
  const r = await api("/api/v1/sos/antifurto/trigger", { method: "POST", token: af, body: { at: Date.now() } });
  if (r.status === 429) limited = i;
  else if (r.status === 201) await api(`/api/v1/sos/${r.json.sosId}/close`, { method: "PUT", token: victim.token });
}
check("trigger em rajada → 429 pelo rate limit", limited !== null, `limitado na tentativa extra ${limited}`);

adminSock.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} ok`);
process.exit(failed.length ? 1 : 0);
