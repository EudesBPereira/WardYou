import { io } from "socket.io-client";
// Separated parents: one child in two families that share nobody else. Found on
// 2026-12-26 (the SOS reached only one side), so every alert is checked on BOTH.
//   E2E_BASE=<url> node --env-file=.env.qa scripts/e2e-two-families.mjs
// Cleanup: cleanup-e2e-users.mjs.
const BASE = process.env.E2E_BASE ?? "http://127.0.0.1:3000";
const STAMP = Date.now();
const results = [];
const check = (name, cond, extra = "") => {
  results.push(!!cond);
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? " — " + extra : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, { method = "GET", token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}
async function user(tag, birthYear) {
  const r = await api("/api/v1/auth/register", {
    method: "POST",
    body: { fullName: tag, email: `wardyou-e2e-2fam-${tag}-${STAMP}@test.local`, password: "Wardyou2026", confirmPassword: "Wardyou2026", birthYear, acceptedTermsVersion: "2026-12-06" },
  });
  if (!r.json?.accessToken) throw new Error(`register ${tag}: ${r.status} ${JSON.stringify(r.json)}`);
  return { id: r.json.userId, token: r.json.accessToken };
}
async function joinAs(owner, family, who, role) {
  await api("/api/v1/families/join", { method: "POST", token: who.token, body: { inviteCode: family.inviteCode } });
  const row = (await api("/api/v1/families/members", { token: owner.token })).json.find((m) => m.userId === who.id && m.familyId === family.id);
  const r = await api(`/api/v1/families/${family.id}/members/${row.id}/approve`, {
    method: "POST", token: owner.token, body: { role, ...(role === "child" ? { parentalConsent: { textVersion: "2026-12-06" } } : {}) },
  });
  return { status: r.status, memberId: row.id };
}
const family = async (owner, name) => (await api("/api/v1/families", { method: "POST", token: owner.token, body: { name } })).json;

const [mom, dad, kid, gran] = [await user("mae", 1985), await user("pai", 1984), await user("filho", 2015), await user("avo", 1945)];
const [A, B] = [await family(mom, "Casa da mae"), await family(dad, "Casa do pai")];
const inA = await joinAs(mom, A, kid, "child");
const inB = await joinAs(dad, B, kid, "child");
check("crianca aprovada nas duas familias", inA.status === 200 && inB.status === 200, `${inA.status}/${inB.status}`);

const events = { mom: [], dad: [] };
const socks = await Promise.all(Object.entries({ mom, dad }).map(async ([k, u]) => {
  const s = io(BASE, { path: "/realtime", auth: { token: u.token }, transports: ["websocket"], reconnection: false });
  s.onAny((name, p) => events[k].push({ name, p }));
  await new Promise((r) => { s.on("connect", r); setTimeout(r, 10000); });
  return s;
}));
const kids = async (u) => ((await api("/api/v1/parental/children", { token: u.token })).json ?? []).filter((c) => c.userId === kid.id).length;
check("cada responsavel ve a crianca uma vez", (await kids(mom)) === 1 && (await kids(dad)) === 1);

// Limits: one policy per child, so the two homes never contradict each other.
const pol = `/api/v1/parental/children/${kid.id}/policy`;
await api(pol, { method: "PUT", token: mom.token, body: { dailyScreenTimeLimitMinutes: 90, isEnabled: true } });
check("limite posto por um aparece para o outro", (await api(pol, { token: dad.token })).json?.dailyScreenTimeLimitMinutes === 90);

// Extra time: both see it, either answers, and it leaves the other's list.
await api("/api/v1/parental/extra-time/request", { method: "POST", token: kid.token, body: { childUserId: kid.id, requestedMinutes: 15 } });
const pend = async (u) => ((await api("/api/v1/parental/extra-time/pending", { token: u.token })).json ?? []).filter((r) => r.childUserId === kid.id);
const [pm, pd] = [await pend(mom), await pend(dad)];
check("pedido de tempo chega aos dois", pm.length === 1 && pd.length === 1, `${pm.length}/${pd.length}`);
const ok = await api(`/api/v1/parental/extra-time/${(pd[0] ?? pm[0])?.id}/approve`, { method: "PUT", token: dad.token });
check("o segundo responsavel aprova, e o pedido some dos dois", ok.status === 200 && !(await pend(mom)).length && !(await pend(dad)).length, `status=${ok.status}`);

// Tasks: created by one, finished by the child, approved by the other.
const task = await api(`/api/v1/parental/children/${kid.id}/tasks`, { method: "POST", token: mom.token, body: { title: "Arrumar o quarto", category: "Household", rewardMinutes: 20 } });
await api("/api/v1/parental/tasks/complete", { method: "POST", token: kid.token, body: { taskId: task.json?.id } });
const comp = async (u) => ((await api("/api/v1/parental/tasks/completions/pending", { token: u.token })).json ?? []).filter((c) => c.childUserId === kid.id);
const [cm, cd] = [await comp(mom), await comp(dad)];
check("tarefa feita aparece para os dois", cm.length === 1 && cd.length === 1, `${cm.length}/${cd.length}`);
const okTask = await api(`/api/v1/parental/tasks/completions/${cd[0]?.id}/approve`, { method: "PUT", token: dad.token, body: {} });
const st = (await api("/api/v1/parental/my-status", { token: kid.token })).json;
check("credito unico: 15 do pedido + 20 da tarefa", okTask.status === 200 && st?.extraMinutesToday === 35, `${okTask.status} extra=${st?.extraMinutesToday}`);

// Map and zones: each home sees the child and is told about ITS zone.
const post = (latitude) => api("/api/v1/locations", { method: "POST", token: kid.token, body: { latitude, longitude: -46.7, accuracyMeters: 10, batteryLevel: 55 } });
await post(-23.58);
const zone = (u, f, name) => api("/api/v1/zones", { method: "POST", token: u.token, body: { familyId: f.id, name, latitude: -23.6, longitude: -46.7, radiusMeters: 200 } });
await zone(mom, A, "Escola A");
await zone(dad, B, "Escola B");
await post(-23.58);
await sleep(500);
await post(-23.6);
await sleep(2500);
const onMap = async (u) => ((await api("/api/v1/families/map", { token: u.token })).json ?? []).filter((m) => m.userId === kid.id && m.latitude != null).length;
check("os dois veem a posicao da crianca, uma vez cada", (await onMap(mom)) === 1 && (await onMap(dad)) === 1, `${await onMap(mom)}/${await onMap(dad)}`);
const zoned = (k) => events[k].filter((e) => e.name === "ZoneTransition").map((e) => e.p.zoneName ?? e.p.zoneId ?? "?");
check("cada casa recebe a chegada na propria zona, uma vez", zoned("mom").length === 1 && zoned("dad").length === 1, JSON.stringify([zoned("mom"), zoned("dad")]));

// A guardian who runs both homes must not see the child twice.
await joinAs(mom, A, gran, "guardian");
await joinAs(dad, B, gran, "guardian");
check("responsavel das duas casas ve a crianca uma vez", (await kids(gran)) === 1, String(await kids(gran)));
check("...e um pedido uma vez", await (async () => {
  await api("/api/v1/parental/extra-time/request", { method: "POST", token: kid.token, body: { childUserId: kid.id, requestedMinutes: 10 } });
  return (await pend(gran)).length === 1;
})());

// Leaving one home: that side loses everything, the other keeps protecting.
const out = await api(`/api/v1/families/${B.id}/members/${inB.memberId}`, { method: "DELETE", token: dad.token });
const dadAfter = await api(pol, { token: dad.token });
const kidAfter = (await api("/api/v1/parental/my-status", { token: kid.token })).json;
check("fora de uma casa, esse lado perde o acesso", out.status < 300 && dadAfter.status === 403 && (await onMap(dad)) === 0, `${out.status}/${dadAfter.status}`);
check("...e a outra continua protegendo, com o mesmo limite", kidAfter?.hasPolicy === true && kidAfter.dailyLimitMinutes === 90 && (await onMap(mom)) === 1, JSON.stringify({ p: kidAfter?.hasPolicy, l: kidAfter?.dailyLimitMinutes }));

socks.forEach((s) => s.close());
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
