import { io } from "socket.io-client";
// e2e for the role-based profile + kids module against the local Node API:
// approval with role, /profile/me derivation, child my-status, extra time,
// task rewards, heartbeat and authz negatives. Cleanup: cleanup-e2e-users.mjs.
const BASE = process.env.E2E_BASE ?? "http://127.0.0.1:3000";
const STAMP = Date.now();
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
  const email = `wardyou-e2e-kids-${tag}-${STAMP}@test.local`;
  const password = "E2e!Kids12345";
  const reg = await api("/api/v1/auth/register", {
    method: "POST",
    body: { fullName: `E2E Kids ${tag}`, email, password, confirmPassword: password, acceptedTermsVersion: "e2e", birthYear: tag === "child" ? 2015 : 1985 },
  });
  if (reg.status !== 200 && reg.status !== 201) throw new Error(`register ${tag}: ${reg.status} ${JSON.stringify(reg.json)}`);
  return { email, userId: reg.json.userId, token: reg.json.accessToken };
}

const admin = await registerAndLogin("admin");
const child = await registerAndLogin("child");
const elder = await registerAndLogin("elder");

// Family + joins
const fam = await api("/api/v1/families", { method: "POST", token: admin.token, body: { name: "E2E Kids Família" } });
check("create family", fam.status === 201 || fam.status === 200, `status=${fam.status}`);
const familyId = fam.json.id;
const inviteCode = fam.json.inviteCode;

const joinC = await api("/api/v1/families/join", { method: "POST", token: child.token, body: { inviteCode } });
check("child joins (pending)", (joinC.status === 200 || joinC.status === 201) && joinC.json.membershipStatus === "pending");
const joinE = await api("/api/v1/families/join", { method: "POST", token: elder.token, body: { inviteCode } });
check("elder joins (pending)", joinE.status === 200 || joinE.status === 201);

// Profile before approval: awaiting an admin → "pending" (NOT "member"), so the
// app routes to the waiting screen instead of the full adult tabs.
const profPending = await api("/api/v1/profile/me", { token: child.token });
check(
  "profile before approval = pending",
  profPending.status === 200 && profPending.json.appProfile === "pending",
  profPending.json?.appProfile,
);

// Approve with role — the moment that decides the app experience.
const membersList = await api("/api/v1/families/members", { token: admin.token });
const cRow = membersList.json.find((m) => m.userId === child.userId);
const eRow = membersList.json.find((m) => m.userId === elder.userId);
const apprC = await api(`/api/v1/families/${familyId}/members/${cRow.id}/approve`, {
  method: "POST", token: admin.token, body: { role: "child", parentalConsent: { textVersion: "e2e" } },
});
check("approve as child", apprC.status === 200 && apprC.json.role === "child" && apprC.json.membershipStatus === "active");
const apprE = await api(`/api/v1/families/${familyId}/members/${eRow.id}/approve`, {
  method: "POST", token: admin.token, body: { role: "elder" },
});
check("approve as elder", apprE.status === 200 && apprE.json.role === "elder");

// Politica de stalkerware (adulto so compartilha a PROPRIA posicao): a bateria/posicao
// do idoso so chegam ao cuidador depois do aceite do proprio idoso.
await api("/api/v1/locations", { method: "POST", token: elder.token, body: { latitude: -23.5, longitude: -46.6, accuracyMeters: 10, batteryLevel: 55 } });
const eldersBefore = await api("/api/v1/elder/elders", { token: admin.token });
const eBefore = (eldersBefore.json ?? []).find((x) => x.userId === elder.userId);
check("cuidador NAO ve a bateria do idoso antes do aceite dele", eBefore && eBefore.batteryLevel == null, String(eBefore?.batteryLevel));
const mapBefore = (await api("/api/v1/families/map", { token: admin.token })).json ?? [];
check("...nem a posicao do idoso no mapa", mapBefore.find((m) => m.userId === elder.userId)?.latitude == null);
const grantElder = await api(`/api/v1/families/${familyId}/members/${elder.userId}/consent`, {
  method: "POST", token: admin.token, body: { type: "LocationSharing", version: "e2e" },
});
check("admin NAO consente por idoso (403)", grantElder.status === 403 && grantElder.json?.code === "ADULT_OWN_CONSENT_REQUIRED", `${grantElder.status} ${grantElder.json?.code}`);
const elderAccept = await api("/api/v1/consents/LocationSharing/accept", { method: "POST", token: elder.token, body: { version: "e2e" } });
check("idoso aceita compartilhar a propria localizacao", [200, 201].includes(elderAccept.status));
const eAfter = ((await api("/api/v1/elder/elders", { token: admin.token })).json ?? []).find((x) => x.userId === elder.userId);
check("depois do aceite o cuidador ve a bateria", eAfter?.batteryLevel === 55, String(eAfter?.batteryLevel));
const elderRevoke = await api("/api/v1/consents/LocationSharing/revoke", { method: "POST", token: elder.token, body: {} });
check("idoso revoga quando quiser", [200, 201, 204].includes(elderRevoke.status));
const eRevoked = ((await api("/api/v1/elder/elders", { token: admin.token })).json ?? []).find((x) => x.userId === elder.userId);
check("...e a bateria some de novo", eRevoked?.batteryLevel == null);

// Brand-new child, nobody opened the panel yet: a guardian landing straight on Schedules
// got 404 (endless spinner). Four reads at once must also not race on the first policy.
const fresh = await Promise.all(["sleep-schedule", "block-schedules", "policy", "apps"].map((p) =>
  api(`/api/v1/parental/children/${child.userId}/${p}`, { token: admin.token })));
check("crianca nova: horarios, politica e apps abrem na primeira leitura, juntos", fresh.every((r) => r.status === 200), fresh.map((r) => r.status).join());

// Profiles after approval
const profC = await api("/api/v1/profile/me", { token: child.token });
check("child profile = child", profC.json?.appProfile === "child", JSON.stringify(profC.json?.appProfile));
const profE = await api("/api/v1/profile/me", { token: elder.token });
check("elder profile = elder", profE.json?.appProfile === "elder");
const profA = await api("/api/v1/profile/me", { token: admin.token });
check("admin profile = guardian", profA.json?.appProfile === "guardian");

// Role change + last-admin guard
// Regra de 2026-12-06 (A1): um adulto ATIVO nao vira crianca/idoso por decisao
// de outro -- isso ligaria controle parental no aparelho de um adulto.
const toChild = await api(`/api/v1/families/${familyId}/members/${eRow.id}/role`, {
  method: "PUT", token: admin.token, body: { role: "child" },
});
check(
  "PUT role adulto ativo→child bloqueado (409)",
  toChild.status === 409 && toChild.json?.code === "ROLE_CHANGE_NEEDS_MEMBER_CONSENT",
  `${toChild.status} ${toChild.json?.code}`,
);
const stillElder = await api("/api/v1/profile/me", { token: elder.token });
check("papel do idoso nao mudou", stillElder.json?.appProfile === "elder");
const meRow = membersList.json.find((m) => m.userId === admin.userId);
const demote = await api(`/api/v1/families/${familyId}/members/${meRow.id}/role`, {
  method: "PUT", token: admin.token, body: { role: "member" },
});
check("last admin cannot demote himself (409)", demote.status === 409);
const roleByChild = await api(`/api/v1/families/${familyId}/members/${eRow.id}/role`, {
  method: "PUT", token: child.token, body: { role: "member" },
});
check("child cannot change roles (403)", roleByChild.status === 403);

// Parental: policy → my-status
// An approved child gets a policy created on first read (enabled by default) so
// the device starts enforcing immediately, without waiting for the guardian to
// open the policy screen. hasPolicy=false only for non-children.
const noStatus = await api("/api/v1/parental/my-status", { token: child.token });
check(
  "my-status auto-creates the policy for a child",
  noStatus.status === 200 && noStatus.json.hasPolicy === true,
  `hasPolicy=${noStatus.json?.hasPolicy}`,
);
const policy = await api(`/api/v1/parental/children/${child.userId}/policy`, {
  method: "PUT", token: admin.token, body: { dailyScreenTimeLimitMinutes: 120, isEnabled: true },
});
check("admin sets policy", policy.status === 200 && policy.json.isEnabled === true);
let st = await api("/api/v1/parental/my-status", { token: child.token });
check("my-status: limit 120, remaining 120", st.json?.hasPolicy && st.json.dailyLimitMinutes === 120 && st.json.remainingMinutes === 120);

// Extra time: request → pending → approve → reflected in my-status
const ask = await api("/api/v1/parental/extra-time/request", {
  method: "POST", token: child.token, body: { childUserId: child.userId, requestedMinutes: 15 },
});
check("child asks +15min", ask.status === 200 || ask.status === 201);
st = await api("/api/v1/parental/my-status", { token: child.token });
check("my-status shows pending request", st.json?.pendingExtraRequest?.requestedMinutes === 15);
const pend = await api("/api/v1/parental/extra-time/pending", { token: admin.token });
const reqRow = pend.json.find((r) => r.childUserId === child.userId);
check("admin sees pending extra time", !!reqRow);
const appr = await api(`/api/v1/parental/extra-time/${reqRow.id}/approve`, { method: "PUT", token: admin.token });
check("admin approves extra time", appr.status === 200 && appr.json.status === "Approved");
st = await api("/api/v1/parental/my-status", { token: child.token });
check("my-status: +15 extra, remaining 135", st.json?.extraMinutesToday === 15 && st.json.remainingMinutes === 135 && !st.json.pendingExtraRequest);

// Tasks: create → child completes → approve → auto-credits time
const task = await api(`/api/v1/parental/children/${child.userId}/tasks`, {
  method: "POST", token: admin.token, body: { title: "Arrumar o quarto", category: "Household", rewardMinutes: 20 },
});
check("admin creates task (+20min)", task.status === 200 || task.status === 201);
const myTasks = await api("/api/v1/parental/tasks/my", { token: child.token });
check("child sees the task", myTasks.json?.tasks?.length === 1);
const done = await api("/api/v1/parental/tasks/complete", {
  method: "POST", token: child.token, body: { taskId: task.json.id, childNote: "feito!" },
});
check("child submits completion", done.status === 200 || done.status === 201);
const pendC = await api("/api/v1/parental/tasks/completions/pending", { token: admin.token });
const compRow = pendC.json.find((c) => c.childUserId === child.userId);
check("admin sees pending completion", !!compRow);
// 3 aprovacoes SIMULTANEAS (dois responsaveis / toque duplo): so uma pode valer.
// Antes era ler-checar-gravar e cada uma criava um credito (2026-12-11: 2 x 15 min).
const apprs = await Promise.all([1, 2, 3].map(() =>
  api(`/api/v1/parental/tasks/completions/${compRow.id}/approve`, { method: "PUT", token: admin.token, body: {} }),
));
const apprStatuses = apprs.map((r) => r.status).sort().join(",");
check("3 aprovacoes simultaneas -> uma 200, duas 409", apprStatuses === "200,409,409", apprStatuses);
check("id malformado -> 400, nao 500",
  (await api("/api/v1/parental/tasks/completions/nao-e-uuid/approve", { method: "PUT", token: admin.token, body: {} })).status === 400);
st = await api("/api/v1/parental/my-status", { token: child.token });
check("task reward credited: extra 35, remaining 155", st.json?.extraMinutesToday === 35 && st.json.remainingMinutes === 155, JSON.stringify({ extra: st.json?.extraMinutesToday, rem: st.json?.remainingMinutes }));

// Heartbeat → guardian sees the child connected
const hb = await api("/api/v1/parental/heartbeat", {
  method: "POST", token: child.token, body: { hasUsageAccess: false, hasAccessibility: false, appVersion: "e2e" },
});
check("child heartbeat", hb.status === 204);
const children = await api("/api/v1/parental/children", { token: admin.token });
const childRow = children.json.find((c) => c.userId === child.userId);
check("guardian sees child connected", childRow?.isConnected === true);

// Elder care: guardian manages medications → elder reads their own schedule
const elders = await api("/api/v1/elder/elders", { token: admin.token });
check("guardian lists elders", elders.status === 200 && elders.json.some((e) => e.userId === elder.userId));
// Dado de saude (LGPD art. 11): sem o aceite do PROPRIO idoso, o cuidador nao toca.
const medsNoConsent = await api(`/api/v1/elder/${elder.userId}/medications`, {
  method: "PUT", token: admin.token,
  body: { medications: [{ name: "Losartana", dosage: "50mg", times: ["08:00"], daysOfWeek: 127 }] },
});
check(
  "cuidador sem aceite do idoso → 403 ELDER_CONSENT_REQUIRED",
  medsNoConsent.status === 403 && medsNoConsent.json?.code === "ELDER_CONSENT_REQUIRED",
  `${medsNoConsent.status} ${medsNoConsent.json?.code}`,
);
const healthOk = await api("/api/v1/consents/HealthData/accept", {
  method: "POST", token: elder.token, body: { version: "e2e" },
});
check("idoso aceita HealthData no proprio aparelho", healthOk.status === 200 || healthOk.status === 201 || healthOk.status === 204);
const meds = await api(`/api/v1/elder/${elder.userId}/medications`, {
  method: "PUT", token: admin.token,
  body: { medications: [{ name: "Losartana", dosage: "50mg", times: ["08:00", "20:00"], daysOfWeek: 127 }] },
});
check("guardian sets medications", meds.status === 200 && meds.json.length === 1);
const myMeds = await api("/api/v1/elder/medications/my", { token: elder.token });
check(
  "elder sees own medications",
  myMeds.status === 200 && myMeds.json[0]?.name === "Losartana" && myMeds.json[0]?.times?.length === 2,
);
const medsByChild = await api(`/api/v1/elder/${elder.userId}/medications`, {
  method: "PUT", token: child.token,
  body: { medications: [] },
});
check("child cannot edit elder medications", medsByChild.status === 403 || medsByChild.status === 404);

// Authz negatives
const childSetsPolicy = await api(`/api/v1/parental/children/${child.userId}/policy`, {
  method: "PUT", token: child.token, body: { dailyScreenTimeLimitMinutes: 999, isEnabled: false },
});
check("child cannot edit own policy (403)", childSetsPolicy.status === 403);
const childApproves = await api(`/api/v1/families/${familyId}/members/${eRow.id}/approve`, {
  method: "POST", token: child.token, body: { role: "member" },
});
check("child cannot approve members (403)", childApproves.status === 403);

// ── Blocked-screen requests → guardian's pending queue → decision ──────────
// The child taps "Pedir liberação" on the native blocked panel; the guardian
// must SEE it (not just get a push) and be able to allow/deny it.
const PKG = "com.example.blocked";
const askAccess = await api("/api/v1/parental/request-app-access", {
  method: "POST", token: child.token, body: { packageName: PKG, label: "Blocked App" },
});
check("child asks to unlock an app", askAccess.status === 200 || askAccess.status === 201);

const pend1 = await api(`/api/v1/parental/children/${child.userId}/requests`, { token: admin.token });
check(
  "guardian sees the app request pending",
  pend1.status === 200 && (pend1.json.appAccess ?? []).some((r) => r.packageName === PKG),
  JSON.stringify(pend1.json?.appAccess ?? []),
);

const childPeeks = await api(`/api/v1/parental/children/${child.userId}/requests`, { token: child.token });
check("child cannot read the pending queue (403)", childPeeks.status === 403);

const decide = await api(`/api/v1/parental/children/${child.userId}/requests/app-access`, {
  method: "POST", token: admin.token, body: { packageName: PKG, approve: true },
});
check("guardian approves the app request", decide.status === 200 || decide.status === 201);

const pend2 = await api(`/api/v1/parental/children/${child.userId}/requests`, { token: admin.token });
check(
  "request leaves the queue once decided",
  pend2.status === 200 && !(pend2.json.appAccess ?? []).some((r) => r.packageName === PKG),
);

const rules = await api(`/api/v1/parental/children/${child.userId}/apps`, { token: admin.token });
check(
  "approving whitelists the app on the device policy",
  rules.status === 200 && (rules.json ?? []).some((r) => r.appPackageName === PKG && r.isWhitelisted),
);

// ── Guardian sets a member's photo (children rarely set their own) ─────────
const cRow2 = (await api("/api/v1/families/members", { token: admin.token })).json?.find(
  (m) => m.userId === child.userId,
);
const tinyPng =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const setAvatar = await api(`/api/v1/families/${familyId}/members/${cRow2.id}/avatar`, {
  method: "PUT", token: admin.token, body: { avatarUrl: tinyPng },
});
check("guardian sets the child's photo", setAvatar.status === 200);

const avatarByChild = await api(`/api/v1/families/${familyId}/members/${cRow2.id}/avatar`, {
  method: "PUT", token: child.token, body: { avatarUrl: tinyPng },
});
check("child cannot change photos (403)", avatarByChild.status === 403);

const badAvatar = await api(`/api/v1/families/${familyId}/members/${cRow2.id}/avatar`, {
  method: "PUT", token: admin.token, body: { avatarUrl: "javascript:alert(1)" },
});
check("invalid photo payload is rejected", badAvatar.status === 400);

// ── Corridas: ler-checar-gravar sem indice unico (2026-12-11) ──────────────
// Cada bloco dispara N requisicoes SIMULTANEAS e confere que so uma vale. Antes
// todas passavam pela checagem e duplicavam o efeito (credito, linha, aviso).
const par = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
const sorted = (rs) => rs.map((r) => r.status).sort().join(",");
const guard2 = await registerAndLogin("guard2");
const solo = await registerAndLogin("solo");
const outs = await Promise.all([1, 2, 3, 4].map((i) => registerAndLogin(`out${i}`)));
await api("/api/v1/families/join", { method: "POST", token: guard2.token, body: { inviteCode } });
const g2row = (await api("/api/v1/families/members", { token: admin.token })).json.find((m) => m.userId === guard2.userId);
await api(`/api/v1/families/${familyId}/members/${g2row.id}/approve`, { method: "POST", token: admin.token, body: { role: "guardian" } });

// Tarefa: 4 envios simultaneos -> 1 conclusao pendente (antes: 4, cada uma creditava).
const raceTask = await api(`/api/v1/parental/children/${child.userId}/tasks`, {
  method: "POST", token: admin.token, body: { title: "Corrida", category: "Household", rewardMinutes: 10 },
});
const extraBefore = (await api("/api/v1/parental/my-status", { token: child.token })).json.extraMinutesToday;
const subs = await par(4, () => api("/api/v1/parental/tasks/complete", { method: "POST", token: child.token, body: { taskId: raceTask.json.id } }));
check("4 envios simultaneos da tarefa -> um 200 e tres 409", sorted(subs) === "200,409,409,409", sorted(subs));
const racePend = (await api("/api/v1/parental/tasks/completions/pending", { token: admin.token })).json.filter((c) => c.childTaskId === raceTask.json.id);
check("...e so uma conclusao pendente", racePend.length === 1, String(racePend.length));
// Dois responsaveis: quem NAO aprovou precisa saber, senao o cartao velho com
// Aprovar/Recusar fica na tela dele (visto no telefone real, 2026-12-21).
const g2sock = io(BASE, { path: "/realtime", auth: { token: guard2.token }, transports: ["websocket"], reconnection: false, timeout: 20000 });
const g2ready = await new Promise((res) => { g2sock.on("connect", () => res(true)); g2sock.on("connect_error", () => res(false)); setTimeout(() => res(false), 20000); });
check("segundo responsavel conectado ao tempo real", g2ready);
const g2heard = new Promise((res) => { g2sock.on("TaskReviewed", (p) => res(p ?? {})); setTimeout(() => res(null), 15000); });
if (racePend[0]) {
  await api(`/api/v1/parental/tasks/completions/${racePend[0].id}/approve`, { method: "PUT", token: admin.token, body: {} });
}
const g2evt = await g2heard;
check("o outro responsavel recebe TaskReviewed quando um aprova", g2evt?.status === "Approved" && g2evt?.childUserId === child.userId, JSON.stringify(g2evt));

// Liberacao sem internet: a crianca e o responsavel recebem a MESMA chave; um estranho nao.
{
  const kc = await api(`/api/v1/parental/children/${child.userId}/offline-key`, { token: child.token });
  const kg = await api(`/api/v1/parental/children/${child.userId}/offline-key`, { token: admin.token });
  const ks = await api(`/api/v1/parental/children/${child.userId}/offline-key`, { token: solo.token });
  check("chave offline: crianca e responsavel iguais, estranho 403",
    kc.status === 200 && kg.status === 200 && /^[0-9a-f]{64}$/.test(kc.json?.key ?? "") && kc.json.key === kg.json.key && ks.status === 403,
    `status=${kc.status}/${kg.status}/${ks.status}`);
  const okUse = await api("/api/v1/parental/offline-release/redeemed", { method: "POST", token: child.token, body: { minutes: 30, redeemedAt: new Date().toISOString() } });
  const badMin = await api("/api/v1/parental/offline-release/redeemed", { method: "POST", token: child.token, body: { minutes: 45, redeemedAt: new Date().toISOString() } });
  const future = await api("/api/v1/parental/offline-release/redeemed", { method: "POST", token: child.token, body: { minutes: 30, redeemedAt: new Date(Date.now() + 3600_000).toISOString() } });
  const notChild = await api("/api/v1/parental/offline-release/redeemed", { method: "POST", token: solo.token, body: { minutes: 30, redeemedAt: new Date().toISOString() } });
  check("uso do codigo offline: aceito, duracao/data invalidas 400, quem nao e crianca 403",
    okUse.status >= 200 && okUse.status < 300 && badMin.status === 400 && future.status === 400 && notChild.status === 403,
    `status=${okUse.status}/${badMin.status}/${future.status}/${notChild.status}`);
}
g2sock.close();
const extraAfter = (await api("/api/v1/parental/my-status", { token: child.token })).json.extraMinutesToday;
check("a recompensa creditou uma vez so (+10, nao +40)", extraAfter - extraBefore === 10, `+${extraAfter - extraBefore}`);

// Fuso SEM push: quem recusa notificacoes tambem manda idioma e fuso. A crianca passa a
// viver em Toquio, e os dias das tarefas abaixo sao os de la.
const CHILD_TZ = "Asia/Tokyo";
{
  const d = await api("/api/v1/devices", { method: "POST", token: child.token, body: { deviceName: "E2E sem push", platform: "Android" } });
  const put = (token, body) => api("/api/v1/devices/locale", { method: "PUT", token, body });
  const ok = await put(child.token, { deviceId: d.json.id, pushLanguage: "en", timeZone: CHILD_TZ });
  const bad = await put(child.token, { deviceId: "x" });
  const alheio = await put(admin.token, { deviceId: d.json.id, pushLanguage: "en", timeZone: "UTC" });
  check("idioma e fuso sem push: 204; corpo ruim 400; aparelho de outra pessoa recusado",
    ok.status === 204 && bad.status === 400 && [403, 404].includes(alheio.status), `status=${ok.status}/${bad.status}/${alheio.status}`);
}
// Tarefas recorrentes + placar (minutos ganhos, sequencia). Dias no fuso DA CRIANCA,
// mesma convencao dos horarios: bit0 = seg ... bit6 = dom.
const todayIdx = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(
  new Intl.DateTimeFormat("en-US", { timeZone: CHILD_TZ, weekday: "short" }).format(new Date()),
);
const otherIdx = (todayIdx + 3) % 7;
const mkTask = (body) => api(`/api/v1/parental/children/${child.userId}/tasks`, { method: "POST", token: admin.token, body: { category: "Habit", rewardMinutes: 10, ...body } });
const scoreBefore = (await api("/api/v1/parental/tasks/my", { token: child.token })).json.score;
check("placar: hoje ja tem minutos e a sequencia conta hoje", scoreBefore?.todayMinutes >= 30 && scoreBefore.streakDays >= 1 && scoreBefore.doneToday === true, JSON.stringify(scoreBefore));

const daily = await mkTask({ title: "Todo dia", isRecurring: true, recurringDays: 127 });
check("tarefa 'todo dia' guarda isRecurring + 127", daily.status === 201 && daily.json.isRecurring === true && daily.json.recurringDays === 127, JSON.stringify(daily.json));
const legacy = await mkTask({ title: "Legada", isRecurring: true, recurringDays: 0 });
check("recorrente sem dias vira 127 (todo dia)", legacy.json.recurringDays === 127, String(legacy.json.recurringDays));
const onceTask = await mkTask({ title: "Uma vez", isRecurring: false, recurringDays: 5 });
check("nao recorrente descarta os dias (0)", onceTask.json.isRecurring === false && onceTask.json.recurringDays === 0, String(onceTask.json.recurringDays));
const badDays = await mkTask({ title: "Dias ruins", isRecurring: true, recurringDays: 200 });
check("recurringDays fora de 0..127 -> 400", badDays.status === 400, String(badDays.status));
const offDay = await mkTask({ title: "Outro dia", isRecurring: true, recurringDays: 1 << otherIdx });
const myT = (await api("/api/v1/parental/tasks/my", { token: child.token })).json.tasks;
const dRow = myT.find((x) => x.id === daily.json.id);
const oRow = myT.find((x) => x.id === offDay.json.id);
check("crianca ve 'todo dia' como valida hoje", dRow?.isDueToday === true && dRow.nextDueDay === null, JSON.stringify(dRow));
check("tarefa de outro dia: isDueToday=false e nextDueDay = o dia marcado", oRow?.isDueToday === false && oRow.nextDueDay === otherIdx, JSON.stringify({ d: oRow?.isDueToday, n: oRow?.nextDueDay, otherIdx }));
const offTry = await api("/api/v1/parental/tasks/complete", { method: "POST", token: child.token, body: { taskId: offDay.json.id } });
check("concluir fora do dia -> 409 TaskNotDueToday", offTry.status === 409 && offTry.json?.code === "TaskNotDueToday", `${offTry.status} ${offTry.json?.code}`);

const dTry = await api("/api/v1/parental/tasks/complete", { method: "POST", token: child.token, body: { taskId: daily.json.id } });
check("'todo dia' pode ser concluida hoje", dTry.status === 200 || dTry.status === 201, String(dTry.status));
await api(`/api/v1/parental/tasks/completions/${dTry.json.id}/approve`, { method: "PUT", token: admin.token, body: { parentNote: "Muito bem!" } });
const dAgain = await api("/api/v1/parental/tasks/complete", { method: "POST", token: child.token, body: { taskId: daily.json.id } });
check("recorrente paga hoje: 2a conclusao no mesmo dia -> 409", dAgain.status === 409, String(dAgain.status));
const scoreAfter = (await api("/api/v1/parental/tasks/my", { token: child.token })).json.score;
check("placar sobe +10 hoje e na semana", scoreAfter.todayMinutes - scoreBefore.todayMinutes === 10 && scoreAfter.weekMinutes - scoreBefore.weekMinutes === 10, JSON.stringify(scoreAfter));
check("sequencia nao regride (>= 1) e best >= streak", scoreAfter.streakDays >= 1 && scoreAfter.bestStreakDays >= scoreAfter.streakDays);
const parentScore = await api(`/api/v1/parental/children/${child.userId}/tasks/score`, { token: admin.token });
check("responsavel ve o mesmo placar da crianca", parentScore.status === 200 && parentScore.json.todayMinutes === scoreAfter.todayMinutes && parentScore.json.streakDays === scoreAfter.streakDays, JSON.stringify(parentScore.json));
const childPeeksScore = await api(`/api/v1/parental/children/${child.userId}/tasks/score`, { token: child.token });
check("crianca nao le o placar pela rota do responsavel (403)", childPeeksScore.status === 403, String(childPeeksScore.status));
const hist = (await api("/api/v1/parental/tasks/my", { token: child.token })).json.completions.find((c) => c.id === dTry.json.id);
check("recado do responsavel volta para a crianca", hist?.parentNote === "Muito bem!", String(hist?.parentNote));

// Tempo extra: 4 pedidos simultaneos -> um unico pedido pendente.
const exReqs = await par(4, () => api("/api/v1/parental/extra-time/request", {
  method: "POST", token: child.token, body: { childUserId: child.userId, requestedMinutes: 5 },
}));
const exIds = new Set(exReqs.map((r) => r.json?.id));
const exPending = (await api("/api/v1/parental/extra-time/pending", { token: admin.token })).json.filter((r) => r.childUserId === child.userId);
check("4 pedidos de tempo extra simultaneos -> um pedido so", exIds.size === 1 && exPending.length === 1, `${exIds.size} ids, ${exPending.length} pendentes`);
if (exPending[0]) await api(`/api/v1/parental/extra-time/${exPending[0].id}/reject`, { method: "PUT", token: admin.token });

// Convite de uso unico: 4 usuarios com o mesmo codigo -> so um entra.
const oneShot = await api(`/api/v1/families/${familyId}/invites`, { method: "POST", token: admin.token, body: {} });
const outJoins = await Promise.all(outs.map((u) => api("/api/v1/families/join", { method: "POST", token: u.token, body: { inviteCode: oneShot.json.inviteCode } })));
const outSorted = sorted(outJoins);
check("convite de uso unico com 4 usuarios simultaneos -> um 200 e tres 400", outSorted === "200,400,400,400", outSorted);
check("...com o codigo InvalidInvitation para quem perdeu", outJoins.filter((r) => r.status === 400).every((r) => r.json?.code === "InvalidInvitation"));

// Mesmo usuario entrando 4x -> uma linha de membro.
const soloJoins = await par(4, () => api("/api/v1/families/join", { method: "POST", token: solo.token, body: { inviteCode } }));
const soloRows = (await api("/api/v1/families/members", { token: admin.token })).json.filter((m) => m.userId === solo.userId);
check("mesmo usuario entra 4x ao mesmo tempo -> uma linha, um 200", sorted(soloJoins) === "200,409,409,409" && soloRows.length === 1, `${sorted(soloJoins)} / ${soloRows.length} linhas`);

// Aprovar o mesmo pedido 3x -> um 200 e dois 409; aprovar x recusar nao se sobrescrevem.
const triple = await Promise.all([0, 1, 2].map(() => api(`/api/v1/families/${familyId}/members/${soloRows[0].id}/approve`, { method: "POST", token: admin.token, body: { role: "member" } })));
check("3 aprovacoes simultaneas do mesmo pedido -> 200,409,409", sorted(triple) === "200,409,409", sorted(triple));
const winner = outs[outJoins.findIndex((r) => r.status === 200)];
const winnerRow = (await api("/api/v1/families/members", { token: admin.token })).json.find((m) => m.userId === winner.userId);
const dec = await Promise.all([
  api(`/api/v1/families/${familyId}/members/${winnerRow.id}/approve`, { method: "POST", token: admin.token, body: { role: "member" } }),
  api(`/api/v1/families/${familyId}/members/${winnerRow.id}/reject`, { method: "POST", token: admin.token, body: {} }),
]);
check("aprovar x recusar simultaneos -> exatamente um vence (200 + 409)", sorted(dec) === "200,409", dec.map((r) => r.status).join("/"));
const decRow = (await api("/api/v1/families/members", { token: admin.token })).json.find((m) => m.userId === winner.userId);
const approvedWon = dec[0].status === 200;
check("...e o estado final e o da decisao que venceu", approvedWon ? decRow?.membershipStatus === "active" : !decRow);

// Dois admins se rebaixando juntos -> a familia nunca fica sem admin.
await api(`/api/v1/families/${familyId}/members/${g2row.id}/role`, { method: "PUT", token: admin.token, body: { role: "admin" } });
const adminRow = (await api("/api/v1/families/members", { token: admin.token })).json.find((m) => m.userId === admin.userId);
const demos = await Promise.all([
  api(`/api/v1/families/${familyId}/members/${g2row.id}/role`, { method: "PUT", token: admin.token, body: { role: "member" } }),
  api(`/api/v1/families/${familyId}/members/${adminRow.id}/role`, { method: "PUT", token: guard2.token, body: { role: "member" } }),
]);
const adminsLeft = (await api("/api/v1/families/members", { token: admin.token })).json.filter((m) => m.role === "admin").length;
check("dois admins se rebaixando juntos -> um 409 e a familia mantem 1 admin", sorted(demos) === "200,409" && adminsLeft === 1, `${sorted(demos)} / ${adminsLeft} admin`);
// Devolve o admin ao usuario "admin" se foi ele quem perdeu o papel (o resto do script nao depende, mas mantem a familia utilizavel).
const adminStill = (await api("/api/v1/families/members", { token: admin.token })).json.find((m) => m.userId === admin.userId);
const survivor = adminStill?.role === "admin" ? admin : guard2;

// SOS: dois responsaveis confirmando/encerrando juntos -> uma unica auditoria cada.
const sosRace = await api("/api/v1/sos", { method: "POST", token: child.token, body: { familyId } });
const sosAcks = await Promise.all([admin, guard2].map((u) => api(`/api/v1/sos/${sosRace.json.id}/acknowledge`, { method: "PUT", token: u.token })));
const ackAudits = (await api("/api/v1/audit/my-data-access?pageSize=100", { token: child.token })).json.items.filter((x) => x.action === "SosAcknowledged");
check("2 confirmacoes simultaneas de SOS -> ambos 200, uma auditoria so", sorted(sosAcks) === "200,200" && ackAudits.length === 1, `${sorted(sosAcks)} / ${ackAudits.length} auditorias`);
const sosCloses = await Promise.all([admin, guard2, admin, guard2].map((u) => api(`/api/v1/sos/${sosRace.json.id}/close`, { method: "PUT", token: u.token })));
const closeAudits = (await api("/api/v1/audit/my-data-access?pageSize=100", { token: child.token })).json.items.filter((x) => x.action === "SosClosed");
check("4 encerramentos simultaneos de SOS -> uma auditoria so", sorted(sosCloses) === "200,200,200,200" && closeAudits.length === 1, `${closeAudits.length} auditorias`);

// Idoso: agenda de remedios e "tomei" simultaneos nao duplicam.
await api("/api/v1/consents/HealthData/accept", { method: "POST", token: elder.token, body: { version: "e2e" } });
const medBody = { medications: [{ name: "Corrida", dosage: "1", times: ["08:00"], daysOfWeek: 127 }] };
const medPuts = await par(4, () => api(`/api/v1/elder/${elder.userId}/medications`, { method: "PUT", token: survivor.token, body: medBody }));
const medList = (await api(`/api/v1/elder/${elder.userId}/medications`, { token: survivor.token })).json;
const medArr = Array.isArray(medList) ? medList : medList.medications ?? [];
check("4 PUTs simultaneos da agenda -> uma copia do remedio", medPuts.every((r) => r.status === 200) && medArr.length === 1, `${medArr.length} remedios`);
const taken = await par(4, () => api(`/api/v1/elder/medications/${medArr[0].id}/taken`, { method: "POST", token: elder.token, body: { time: "08:00" } }));
const adh = (await api("/api/v1/elder/adherence/my", { token: elder.token })).json;
check("4 \"tomei\" simultaneos -> uma dose registrada", taken.every((r) => r.status === 200) && adh.length === 1, `${adh.length} registros`);

// Consentimento: 4 aceites simultaneos -> exatamente um ativo.
const accepts = await par(4, () => api("/api/v1/consents/LocationSharing/accept", { method: "POST", token: guard2.token, body: { version: "e2e" } }));
const activeLoc = (await api("/api/v1/consents", { token: guard2.token })).json.filter((c) => c.type === "LocationSharing" && c.isActive);
check("4 aceites simultaneos de consentimento -> um ativo so", accepts.every((r) => r.status === 200) && activeLoc.length === 1, `${activeLoc.length} ativos`);

// Aparelho: 4 registros simultaneos do mesmo aparelho -> uma linha.
const devs = await par(4, () => api("/api/v1/auth/register-device", { method: "POST", token: solo.token, body: { deviceName: "Pixel Corrida", platform: "Android" } }));
const devList = (await api("/api/v1/devices", { token: solo.token })).json ?? [];
check("4 registros simultaneos do mesmo aparelho -> um device", new Set(devs.map((r) => r.json?.deviceId)).size === 1 && devList.length === 1, `${devList.length} devices`);

// O mesmo celular com dois registros (reinstalou, ou o app se registrou de novo) nao cobra em dobro.
{
  // `survivor`: a corrida dos admins acima pode ter rebaixado o `admin`.
  const day = (await api(`/api/v1/parental/children/${child.userId}/usage-summary`, { token: survivor.token })).json.usageDate;
  const before = (await api("/api/v1/parental/my-status", { token: child.token })).json.usedMinutesToday;
  const send = async (deviceName, usedMinutes) => {
    const d = await api("/api/v1/devices", { method: "POST", token: child.token, body: { deviceName, platform: "Android" } });
    return api("/api/v1/parental/usage-summary", {
      method: "POST", token: child.token,
      body: { childUserId: child.userId, deviceId: d.json.id, usageDate: day, items: [{ appPackageName: "com.e2e.dobro", appDisplayName: "Dobro", usedMinutes }] },
    });
  };
  const sent = [await send("Redmi Dobro", 10), await send("Redmi Dobro", 12), await send("Tablet Dobro", 5)];
  const sumRes = await api(`/api/v1/parental/children/${child.userId}/usage-summary`, { token: survivor.token });
  const rows = (sumRes.json?.items ?? []).filter((i) => i.appPackageName === "com.e2e.dobro");
  if (!sumRes.json?.items) console.log("usage-summary inesperado:", sumRes.status, JSON.stringify(sumRes.json).slice(0, 300));
  const after = (await api("/api/v1/parental/my-status", { token: child.token })).json.usedMinutesToday;
  check("uso: mesmo celular registrado 2x conta 1x, outro celular soma", rows.length === 1 && rows[0].usedMinutes === 17 && after - before === 17,
    `status=${sent.map((r) => r.status)} linhas=${JSON.stringify(rows)} delta=${after - before}`);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
