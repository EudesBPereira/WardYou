// e2e dos fluxos de PRE-LANCAMENTO (rodada de 2026-12-06) contra uma API real
// com Postgres real -- os caminhos que nenhum teste unitario exercita: aceite no
// cadastro, localizacao opt-in de adulto, SOS reconhecido ("Estou indo"),
// exclusao de conta (propria e da crianca) e exportacao.
//
//   E2E_BASE=http://127.0.0.1:3000 node scripts/e2e-launch.mjs
//
// Usuarios com e-mail wardyou-e2e-launch-*@test.local (cleanup-e2e-users.mjs).
import { io } from "socket.io-client";

const BASE = process.env.E2E_BASE ?? "http://127.0.0.1:3000";
const STAMP = Date.now();
const PASSWORD = "E2e!Launch12345";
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

const emailOf = (tag) => `wardyou-e2e-launch-${tag}-${STAMP}@test.local`;

async function register(tag, extra = {}) {
  return api("/api/v1/auth/register", {
    method: "POST",
    body: { fullName: `Launch ${tag}`, email: emailOf(tag), password: PASSWORD, confirmPassword: PASSWORD, ...extra },
  });
}

async function registerAndLogin(tag) {
  const reg = await register(tag, { acceptedTermsVersion: "2026-12-06", birthYear: tag === "child" ? 2015 : 1985 });
  if (reg.status !== 200 && reg.status !== 201) throw new Error(`register ${tag}: ${reg.status} ${JSON.stringify(reg.json)}`);
  return { email: emailOf(tag), userId: reg.json.userId, token: reg.json.accessToken };
}

const login = (tag) => api("/api/v1/auth/login", { method: "POST", body: { email: emailOf(tag), password: PASSWORD } });

// --- 1. Cadastro exige aceite de Termos/Privacidade (E1/K1)
const noTerms = await register("noterms");
check("cadastro SEM aceite de Termos e recusado", noTerms.status === 400, `status=${noTerms.status}`);

const admin = await registerAndLogin("admin");
const adult = await registerAndLogin("adult");
const child = await registerAndLogin("child");
const solo = await registerAndLogin("solo");
const trial = await registerAndLogin("trial");

// --- 1b. Conta sem aceite de Termos (o login Google cria a conta sem o formulario)
// O perfil denuncia (termsAccepted=false) e o app segura na tela de aceite.
// Simulado revogando o aceite -- da no mesmo estado sem precisar do Google.
const late = await registerAndLogin("late");
const profileOf = async (u) => (await api("/api/v1/profile/me", { token: u.token })).json;
check("conta cadastrada pelo formulario: termsAccepted=true", (await profileOf(late))?.termsAccepted === true);
await api("/api/v1/consents/TermsAndPrivacy/revoke", { method: "POST", token: late.token, body: {} });
check("sem aceite ativo: termsAccepted=false", (await profileOf(late))?.termsAccepted === false);
const lateBad = await api("/api/v1/consents/registration", { method: "POST", token: late.token, body: { acceptedTermsVersion: "2026-12-06", birthYear: 3000 } });
check("aceite tardio com ano invalido → 400", lateBad.status === 400, `status=${lateBad.status}`);
const lateYear = new Date().getUTCFullYear() - 15;
const lateOk = await api("/api/v1/consents/registration", { method: "POST", token: late.token, body: { acceptedTermsVersion: "2026-12-06", birthYear: lateYear } });
check("aceite tardio → 201, menor detectado", lateOk.status === 201 && lateOk.json?.isMinor === true, `${lateOk.status} ${JSON.stringify(lateOk.json)}`);
check("depois do aceite: termsAccepted=true", (await profileOf(late))?.termsAccepted === true);
const lateAgain = await api("/api/v1/consents/registration", { method: "POST", token: late.token, body: { acceptedTermsVersion: "2026-12-06", birthYear: 1985 } });
check("aceite repetido → 200 sem duplicar (idempotente)", lateAgain.status === 200, `status=${lateAgain.status}`);
const lateAnon = await api("/api/v1/consents/registration", { method: "POST", body: { acceptedTermsVersion: "2026-12-06", birthYear: 1985 } });
check("aceite tardio sem token → 401", lateAnon.status === 401, `status=${lateAnon.status}`);

const fam = await api("/api/v1/families", { method: "POST", token: admin.token, body: { name: "Launch Família" } });
check("cria familia", fam.status === 200 || fam.status === 201);
const familyId = fam.json.id;
for (const u of [adult, child]) {
  await api("/api/v1/families/join", { method: "POST", token: u.token, body: { inviteCode: fam.json.inviteCode } });
}
const members = (await api("/api/v1/families/members", { token: admin.token })).json;
const rowOf = (u) => members.find((m) => m.userId === u.userId);

// --- 2. Consentimento parental na aprovacao de crianca (K2)
const noParental = await api(`/api/v1/families/${familyId}/members/${rowOf(child).id}/approve`, {
  method: "POST", token: admin.token, body: { role: "child" },
});
check("aprovar crianca SEM consentimento parental → 400", noParental.status === 400 && noParental.json?.code === "PARENTAL_CONSENT_REQUIRED", `${noParental.status} ${noParental.json?.code}`);
const okChild = await api(`/api/v1/families/${familyId}/members/${rowOf(child).id}/approve`, {
  method: "POST", token: admin.token, body: { role: "child", parentalConsent: { textVersion: "2026-12-06" } },
});
check("aprovar crianca COM consentimento parental", okChild.status === 200 && okChild.json?.role === "child");
const okAdult = await api(`/api/v1/families/${familyId}/members/${rowOf(adult).id}/approve`, {
  method: "POST", token: admin.token, body: { role: "member" },
});
check("aprovar adulto como membro", okAdult.status === 200);

// Politica de stalkerware: o papel "crianca" nao e um jeito de contornar o consentimento de um
// adulto. Quem declarou 18+ nao pode ser aprovado como crianca, nem com "consentimento parental".
const joinTrial = await api("/api/v1/families/join", { method: "POST", token: trial.token, body: { inviteCode: fam.json.inviteCode } });
check("adulto pede para entrar", joinTrial.status === 200 || joinTrial.status === 201, `status=${joinTrial.status}`);
const trialRow = ((await api("/api/v1/families/members", { token: admin.token })).json ?? []).find((m) => m.userId === trial.userId);
const adultAsChild = await api(`/api/v1/families/${familyId}/members/${trialRow.id}/approve`, {
  method: "POST", token: admin.token, body: { role: "child", parentalConsent: { textVersion: "2026-12-06" } },
});
check("aprovar ADULTO (declarou 18+) como crianca → 409", adultAsChild.status === 409 && adultAsChild.json?.code === "CHILD_ROLE_REQUIRES_MINOR", `${adultAsChild.status} ${adultAsChild.json?.code}`);
await api(`/api/v1/families/${familyId}/members/${trialRow.id}/reject`, { method: "POST", token: admin.token });
const adultToChild = await api(`/api/v1/families/${familyId}/members/${rowOf(adult).id}/role`, { method: "PUT", token: admin.token, body: { role: "child" } });
check("adulto ativo → crianca por PUT role segue bloqueado (409)", adultToChild.status === 409, `status=${adultToChild.status}`);

// --- 3. Localizacao de ADULTO e opt-in (D4)
await api("/api/v1/locations", { method: "POST", token: adult.token, body: { latitude: -23.55, longitude: -46.63, accuracyMeters: 10, batteryLevel: 9, locationLabel: "Rua E2E" } });
const mapOf = async () => (await api("/api/v1/families/map", { token: admin.token })).json ?? [];
const membersOf = async () => (await api("/api/v1/families/members", { token: admin.token })).json ?? [];
const adultPin = (map) => map.find((m) => m.userId === adult.userId);
let map = await mapOf();
check("adulto SEM aceite nao aparece no mapa", adultPin(map) && adultPin(map).latitude == null, JSON.stringify(adultPin(map)?.latitude));
check("...nem a bateria dele (mapa)", adultPin(map)?.batteryLevel == null && adultPin(map)?.status !== "alert", JSON.stringify({ b: adultPin(map)?.batteryLevel, s: adultPin(map)?.status }));
let adultRow = (await membersOf()).find((m) => m.userId === adult.userId);
check("...nem bateria/rotulo/alerta na lista de membros", adultRow && adultRow.batteryLevel == null && adultRow.lastLocationLabel == null && adultRow.status !== "alert", JSON.stringify(adultRow ?? null).slice(0, 200));

const thirdParty = await api(`/api/v1/families/${familyId}/members/${adult.userId}/consent`, {
  method: "POST", token: admin.token, body: { type: "LocationSharing", version: "e2e" },
});
check("admin NAO concede localizacao em nome de adulto → 403", thirdParty.status === 403 && thirdParty.json?.code === "ADULT_OWN_CONSENT_REQUIRED", `${thirdParty.status} ${thirdParty.json?.code}`);
map = await mapOf();
check("...e o adulto continua fora do mapa", adultPin(map)?.latitude == null);

const accept = await api("/api/v1/consents/LocationSharing/accept", { method: "POST", token: adult.token, body: { version: "e2e" } });
check("adulto aceita compartilhar a propria localizacao", [200, 201, 204].includes(accept.status));
await api("/api/v1/locations", { method: "POST", token: adult.token, body: { latitude: -23.56, longitude: -46.64, accuracyMeters: 10 } });
map = await mapOf();
check("adulto COM aceite aparece no mapa", adultPin(map)?.latitude != null);
check("...com a bateria", adultPin(map)?.batteryLevel === 9, String(adultPin(map)?.batteryLevel));

const revoke = await api("/api/v1/consents/LocationSharing/revoke", { method: "POST", token: adult.token, body: {} });
check("adulto revoga", [200, 201, 204].includes(revoke.status));
map = await mapOf();
check("revogacao do titular vence: some do mapa", adultPin(map)?.latitude == null);
adultRow = (await membersOf()).find((m) => m.userId === adult.userId);
check("...e a bateria some da lista de membros", adultRow?.batteryLevel == null, String(adultRow?.batteryLevel));

// Crianca coberta pelo consentimento parental: o responsavel CONTINUA vendo a bateria.
await api("/api/v1/locations", { method: "POST", token: child.token, body: { latitude: -23.58, longitude: -46.66, accuracyMeters: 10, batteryLevel: 31 } });
const childRow = (await membersOf()).find((m) => m.userId === child.userId);
check("responsavel ve a bateria da crianca", childRow?.batteryLevel === 31, String(childRow?.batteryLevel));

// --- 4. Crianca nao desliga a propria localizacao (D11)
const childRevoke = await api("/api/v1/consents/LocationSharing/revoke", { method: "POST", token: child.token, body: {} });
check("crianca nao revoga a propria localizacao → 403", childRevoke.status === 403 && childRevoke.json?.code === "CHILD_CANNOT_REVOKE", `${childRevoke.status} ${childRevoke.json?.code}`);

// O aparelho da crianca precisa SABER que o compartilhamento esta valendo (consentimento parental),
// senao a tarefa de presenca nunca envia a posicao dela.
const childConsents = (await api("/api/v1/consents", { token: child.token })).json ?? [];
check("GET /consents da crianca reflete o consentimento parental de localizacao", childConsents.some((c) => c.type === "LocationSharing" && c.isActive), JSON.stringify(childConsents.map((c) => c.type)));
const adultConsentsNow = (await api("/api/v1/consents", { token: adult.token })).json ?? [];
check("...e o adulto (que revogou) NAO tem LocationSharing ativo", !adultConsentsNow.some((c) => c.type === "LocationSharing" && c.isActive));

// "Revogar tudo" (Privacidade) nao pode furar o D11: antes de 2026-12-22 a crianca
// recebia 403 acima, mas este botao derrubava o que o RESPONSAVEL concedeu.
const childAll = await api("/api/v1/privacy/revoke-all-consents", { method: "POST", token: child.token, body: {} });
check("crianca em 'Revogar tudo': nada do que o responsavel concedeu cai", childAll.status === 200 && childAll.json?.revokedFamilyConsents === 0, JSON.stringify(childAll.json));
const childAfterAll = (await mapOf()).find((m) => m.userId === child.userId);
check("...e o responsavel continua vendo onde ela esta", childAfterAll?.latitude != null, String(childAfterAll?.latitude));
check("...nem a localizacao dela, nem o aceite dos Termos", (await profileOf(child))?.termsAccepted === true && ((await api("/api/v1/consents", { token: child.token })).json ?? []).some((c) => c.type === "LocationSharing" && c.isActive));
// Adulto: desliga as permissoes, mas nao o aceite dos Termos (isso seria sair da conta).
await api("/api/v1/consents/LocationSharing/accept", { method: "POST", token: adult.token, body: { version: "e2e" } });
const adultAll = await api("/api/v1/privacy/revoke-all-consents", { method: "POST", token: adult.token, body: {} });
const adultAfterAll = (await api("/api/v1/consents", { token: adult.token })).json ?? [];
check("adulto em 'Revogar tudo': a localizacao cai", adultAll.status === 200 && !adultAfterAll.some((c) => c.type === "LocationSharing" && c.isActive), JSON.stringify(adultAll.json));
check("...mas o aceite dos Termos fica (nao cai na tela de aceite)", (await profileOf(adult))?.termsAccepted === true);

// --- 5. SOS reconhecido ("Estou indo") -- K5
const sos = await api("/api/v1/sos", {
  method: "POST", token: child.token,
  body: { familyId, latitude: -23.57, longitude: -46.65, sendLocation: true, batteryLevel: 42 },
});
check("crianca aciona SOS", sos.status === 200 || sos.status === 201, `status=${sos.status}`);
const sosId = sos.json?.id ?? sos.json?.sosId;
const incoming = await api("/api/v1/sos/incoming", { token: admin.token });
const inc = (incoming.json ?? []).find((s) => s.id === sosId);
check("responsavel recebe SOS com posicao e nome", inc && inc.latitude != null && !!inc.triggeredByName, JSON.stringify(inc ?? null).slice(0, 160));
const ack = await api(`/api/v1/sos/${sosId}/acknowledge`, { method: "PUT", token: admin.token });
check("responsavel toca 'Estou indo'", ack.status === 200 || ack.status === 204, `status=${ack.status}`);
const mine = await api("/api/v1/sos/active", { token: child.token });
const mySos = (mine.json ?? []).find((s) => s.id === sosId);
check("quem acionou ve 'X viu e esta indo' e o alerta NAO some", mySos && mySos.acknowledged === true && !!mySos.acknowledgedByName, JSON.stringify(mySos ?? null).slice(0, 160));
check("recipientCount presente", typeof mySos?.recipientCount === "number", String(mySos?.recipientCount));
const close = await api(`/api/v1/sos/${sosId}/close`, { method: "PUT", token: child.token });
check("quem acionou ainda consegue encerrar", close.status === 200 || close.status === 204, `status=${close.status}`);

// --- 5b. Crianca em DUAS familias (pais separados): o SOS chega aos dois lados
const other = await registerAndLogin("other");
const fam2 = await api("/api/v1/families", { method: "POST", token: other.token, body: { name: "Zz Outra casa" } });
await api("/api/v1/families/join", { method: "POST", token: child.token, body: { inviteCode: fam2.json.inviteCode } });
const kidRow2 = (await api("/api/v1/families/members", { token: other.token })).json.find((m) => m.userId === child.userId);
const okChild2 = await api(`/api/v1/families/${fam2.json.id}/members/${kidRow2.id}/approve`, {
  method: "POST", token: other.token, body: { role: "child", parentalConsent: { textVersion: "2026-12-06" } },
});
check("crianca aprovada tambem na segunda familia", okChild2.status === 200, `status=${okChild2.status}`);
const sos2 = await api("/api/v1/sos", { method: "POST", token: child.token, body: { familyId, latitude: -23.57, longitude: -46.65, sendLocation: true } });
const seenBy = async (u) => ((await api("/api/v1/sos/incoming", { token: u.token })).json ?? []).find((s) => s.id === sos2.json?.id);
const [seenA, seenB] = [await seenBy(admin), await seenBy(other)];
check("SOS chega ao responsavel das duas familias", !!seenA && !!seenB && seenB.latitude != null && seenB.canClose === true, JSON.stringify({ a: !!seenA, b: seenB ?? null }).slice(0, 160));
check("...e conta as pessoas das duas (3)", sos2.json?.recipientCount === 3, String(sos2.json?.recipientCount));
check("quem nao e de nenhuma das duas nao ve", !(await seenBy(solo)));
const soloAck = await api(`/api/v1/sos/${sos2.json?.id}/acknowledge`, { method: "PUT", token: solo.token });
check("...nem responde por ela → 404", soloAck.status === 404, `status=${soloAck.status}`);
const ack2 = await api(`/api/v1/sos/${sos2.json?.id}/acknowledge`, { method: "PUT", token: other.token });
const close2 = await api(`/api/v1/sos/${sos2.json?.id}/close`, { method: "PUT", token: other.token });
check("responsavel da segunda familia responde e encerra", ack2.status === 200 && close2.status === 200, `${ack2.status}/${close2.status}`);

const delShared = await api(`/api/v1/privacy/account/${child.userId}`, { method: "DELETE", token: admin.token });
check("um lado nao apaga a conta da crianca que esta tambem na outra familia → 409", delShared.status === 409 && delShared.json?.code === "CHILD_IN_OTHER_FAMILIES", `${delShared.status} ${delShared.json?.code}`);
const left2 = await api(`/api/v1/families/${fam2.json.id}/members/${kidRow2.id}`, { method: "DELETE", token: other.token });
const sos3 = await api("/api/v1/sos", { method: "POST", token: child.token, body: { familyId: fam2.json.id, sendLocation: false } });
const [after1, after2] = [((await api("/api/v1/sos/incoming", { token: admin.token })).json ?? []), ((await api("/api/v1/sos/incoming", { token: other.token })).json ?? [])];
check("fora da segunda familia, o SOS so chega a primeira", left2.status < 300 && after1.some((s) => s.id === sos3.json?.id) && !after2.some((s) => s.id === sos3.json?.id), `saida=${left2.status}`);
await api(`/api/v1/sos/${sos3.json?.id}/close`, { method: "PUT", token: child.token });

// --- 6. Exportacao (LGPD art. 18)
const exp = await api("/api/v1/privacy/export", { method: "POST", token: adult.token, body: {} });
check("exportacao de dados responde", exp.status === 200, `status=${exp.status}`);

// --- 6b. Aceite da divulgacao em destaque registrado no servidor (E2, LGPD art. 8 par. 2)
const disc = (body) => api("/api/v1/consents/disclosures", { method: "POST", token: adult.token, body });
const d1 = await disc({ kind: "antifurtoDeviceAdmin", version: 1 });
check("aceite de divulgacao registrado → 201", d1.status === 201, `status=${d1.status}`);
const d1b = await disc({ kind: "antifurtoDeviceAdmin", version: 1 });
check("reenvio do mesmo aceite e idempotente", d1b.status === 201 && d1b.json?.id === d1.json?.id);
await disc({ kind: "backgroundLocation", version: 1 });
await disc({ kind: "antifurtoDeviceAdmin", version: 2 });
const myConsents = (await api("/api/v1/consents", { token: adult.token })).json ?? [];
const discRows = myConsents.filter((c) => c.type === "PermissionDisclosure" && c.isActive);
check(
  "texto novo do MESMO kind substitui; outro kind fica",
  discRows.length === 2 && discRows.some((c) => c.version === "antifurtoDeviceAdmin:v2") && discRows.some((c) => c.version === "backgroundLocation:v1"),
  JSON.stringify(discRows.map((c) => c.version)),
);
const dBad = await disc({ kind: "camera", version: 1 });
check("kind desconhecido → 400", dBad.status === 400, `status=${dBad.status}`);
const dGeneric = await api("/api/v1/consents/PermissionDisclosure/accept", { method: "POST", token: adult.token, body: { version: "x" } });
check("accept generico NAO grava divulgacao (revogaria os outros kinds)", dGeneric.status === 400, `status=${dGeneric.status}`);

// --- 7. hasPassword em /profile/me
const me = await api("/api/v1/profile/me", { token: solo.token });
check("/profile/me traz hasPassword=true para conta com senha", me.json?.hasPassword === true);

// --- 7b. App novo no aparelho da crianca avisa o responsavel (mas nao no 1o relatorio)
const adminSock = io(BASE, { path: "/realtime", auth: { token: admin.token }, transports: ["websocket"], reconnection: false });
await new Promise((res) => { adminSock.on("connect", res); setTimeout(res, 10000); });
const discovered = [];
adminSock.on("ChildAppsDiscovered", (p) => discovered.push(p));
const myApps = (apps) => api("/api/v1/parental/my-apps", { method: "POST", token: child.token, body: { apps } });
const first = await myApps([{ packageName: "com.e2e.alpha", label: "Alpha" }, { packageName: "com.e2e.beta", label: "Beta" }]);
await new Promise((r) => setTimeout(r, 1200));
check("1o relatorio de apps (o celular inteiro) NAO avisa", first.json?.added === 2 && discovered.length === 0, `added=${first.json?.added} eventos=${discovered.length}`);
const again = await myApps([{ packageName: "com.e2e.alpha", label: "Alpha" }, { packageName: "com.e2e.beta", label: "Beta" }]);
await new Promise((r) => setTimeout(r, 800));
check("relatorio repetido (nada novo) NAO avisa", again.json?.added === 0 && discovered.length === 0);
await myApps([{ packageName: "com.e2e.alpha", label: "Alpha" }, { packageName: "com.e2e.beta", label: "Beta" }, { packageName: "com.e2e.gamma", label: "Gamma" }]);
await new Promise((r) => setTimeout(r, 1200));
check(
  "app novo depois do 1o relatorio avisa o responsavel",
  discovered.length === 1 && discovered[0].childUserId === child.userId && discovered[0].count === 1,
  JSON.stringify(discovered),
);

// App que o aparelho deixa de reportar sai da lista (lib/installedApps.ts).
const E2E = (...names) => names.map((n) => ({ packageName: `com.e2e.${n}`, label: n }));
const appsUrl = `/api/v1/parental/children/${child.userId}/apps`;
const listed = async () => ((await api(appsUrl, { token: admin.token })).json ?? []).map((a) => a.appPackageName.replace("com.e2e.", "")).sort().join(",");
const saveApps = async (allowed) => {
  const rows = (await api(appsUrl, { token: admin.token })).json;
  return api(`${appsUrl}/rules`, {
    method: "PUT", token: admin.token,
    body: { rules: rows.map((r) => ({ appPackageName: r.appPackageName, appDisplayName: r.appDisplayName, isBlocked: r.isBlocked, dailyLimitMinutes: r.dailyLimitMinutes, isWhitelisted: r.isWhitelisted || r.appPackageName === allowed, appCategory: r.appCategory })) },
  });
};
await myApps(E2E("alpha", "beta"));
check("sem celular registrado nao remove nada", (await listed()) === "alpha,beta,gamma", await listed());
const phone = await api("/api/v1/devices", { method: "POST", token: child.token, body: { deviceName: "E2E 1", platform: "Android" } });
const pruned = await myApps(E2E("alpha", "beta"));
check("app desinstalado sai da lista", pruned.json?.removed === 1 && (await listed()) === "alpha,beta", `registro=${phone.status} removed=${pruned.json?.removed} lista=${await listed()}`);
const saved = await saveApps("com.e2e.beta");
await myApps(E2E("alpha"));
check("app liberado pelo responsavel fica, mesmo desinstalado", saved.status === 200 && (await listed()) === "alpha,beta", `${saved.status} ${await listed()}`);
const before = discovered.length;
await myApps(E2E("alpha", "beta", "delta"));
await new Promise((r) => setTimeout(r, 1200));
check("app novo avisa mesmo depois de o responsavel salvar a tela", discovered.length === before + 1, `eventos=${discovered.length - before}`);
await api("/api/v1/devices", { method: "POST", token: child.token, body: { deviceName: "E2E 2", platform: "Android" } });
await myApps(E2E("alpha", "beta"));
check("com dois celulares nao remove nada", (await listed()) === "alpha,beta,delta", await listed());
adminSock.close();

// --- 7c. Zona segura: chegada/saida, sem oscilar na borda (histerese)
// Raio 200 m em (-23.60, -46.70). 1 grau de latitude ~ 111.2 km.
const ZLAT = -23.6, ZLNG = -46.7;
const northOf = (m) => ({ latitude: ZLAT + m / 111200, longitude: ZLNG, accuracyMeters: 10 });
const zone = await api("/api/v1/zones", {
  method: "POST", token: admin.token,
  body: { familyId, name: "Escola E2E", latitude: ZLAT, longitude: ZLNG, radiusMeters: 200, memberUserIds: [child.userId] },
});
check("cria zona segura", zone.status === 200 || zone.status === 201, `status=${zone.status}`);
const zSock = io(BASE, { path: "/realtime", auth: { token: admin.token }, transports: ["websocket"], reconnection: false });
await new Promise((res) => { zSock.on("connect", res); setTimeout(res, 10000); });
const zEvents = [];
zSock.on("ZoneTransition", (p) => zEvents.push(p));
const childAt = async (m) => {
  await api("/api/v1/locations", { method: "POST", token: child.token, body: northOf(m) });
  await new Promise((r) => setTimeout(r, 500));
};
await childAt(1000); // linha de base: fora
await childAt(50);   // entrou
check("chegada na zona avisa o responsavel", zEvents.length === 1 && zEvents[0].entered === true && zEvents[0].userId === child.userId, JSON.stringify(zEvents));
await childAt(230);  // borda + jitter (raio 200, folga 50): continua dentro
await childAt(150);
await childAt(240);
check("oscilar na borda NAO gera saida/chegada", zEvents.length === 1, JSON.stringify(zEvents.map((e) => e.entered)));
await childAt(600);  // saiu de verdade
for (let i = 0; i < 20 && zEvents.length < 2; i++) await new Promise((r) => setTimeout(r, 250)); // o aviso pode atrasar na rede
check("saida real avisa", zEvents.length === 2 && zEvents[1].entered === false, JSON.stringify(zEvents.map((e) => e.entered)));
await childAt(50); // de volta a escola
for (let i = 0; i < 20 && zEvents.length < 3; i++) await new Promise((r) => setTimeout(r, 250));
const nAntes = zEvents.length;
const movida = await api(`/api/v1/zones/${zone.json.id}`, {
  method: "PUT", token: admin.token,
  body: { familyId, name: "Escola E2E", ...northOf(5000), radiusMeters: 200, memberUserIds: [child.userId] },
});
check("responsavel muda a zona de lugar", movida.status === 200, `status=${movida.status}`);
await childAt(50);
await new Promise((r) => setTimeout(r, 1500));
check("mudar a zona de lugar NAO inventa saida", nAntes === 3 && zEvents.length === 3, JSON.stringify(zEvents.map((e) => e.entered)));
await childAt(5000);
for (let i = 0; i < 20 && zEvents.length < 4; i++) await new Promise((r) => setTimeout(r, 250));
check("...e a chegada no lugar novo avisa", zEvents.length === 4 && zEvents[3].entered === true, JSON.stringify(zEvents.map((e) => e.entered)));
const foraDoMapa = await api(`/api/v1/zones/${zone.json.id}`, {
  method: "PUT", token: admin.token,
  body: { familyId, name: "Escola E2E", latitude: 999, longitude: 0, radiusMeters: 200 },
});
check("coordenada impossivel -> 400", foraDoMapa.status === 400, `status=${foraDoMapa.status}`);
zSock.close();

// --- 8. Exclusao da conta da CRIANCA pelo responsavel (K4)
const byAdult = await api(`/api/v1/privacy/account/${child.userId}`, { method: "DELETE", token: adult.token });
check("adulto que nao e responsavel NAO apaga a crianca", byAdult.status === 403 || byAdult.status === 404 || byAdult.status === 409, `status=${byAdult.status}`);
const delChild = await api(`/api/v1/privacy/account/${child.userId}`, { method: "DELETE", token: admin.token });
check("responsavel apaga a conta da crianca → 204", delChild.status === 204, `${delChild.status} ${delChild.json?.code ?? ""}`);
const childLogin = await login("child");
check("crianca apagada nao consegue mais entrar", childLogin.status === 401 || childLogin.status === 400 || childLogin.status === 404, `status=${childLogin.status}`);
const childOldToken = await api("/api/v1/profile/me", { token: child.token });
check("token antigo da crianca deixa de valer", childOldToken.status === 401 || childOldToken.status === 404, `status=${childOldToken.status}`);
const afterMembers = (await api("/api/v1/families/members", { token: admin.token })).json ?? [];
check("crianca sumiu da familia", !afterMembers.some((m) => m.userId === child.userId));

// --- 9. Exclusao da PROPRIA conta (K4)
const noPwd = await api("/api/v1/privacy/account", { method: "DELETE", token: solo.token, body: {} });
check("sem senha → 400 PASSWORD_REQUIRED", noPwd.status === 400, `${noPwd.status} ${noPwd.json?.code}`);
const badPwd = await api("/api/v1/privacy/account", { method: "DELETE", token: solo.token, body: { password: "errada123!" } });
check("senha errada → 403", badPwd.status === 403, `${badPwd.status} ${badPwd.json?.code}`);
const delSelf = await api("/api/v1/privacy/account", { method: "DELETE", token: solo.token, body: { password: PASSWORD } });
check("exclusao propria com senha → 204", delSelf.status === 204, `${delSelf.status} ${delSelf.json?.code ?? ""}`);
const soloLogin = await login("solo");
check("conta apagada nao entra mais", soloLogin.status !== 200, `status=${soloLogin.status}`);
const reuse = await register("solo", { acceptedTermsVersion: "2026-12-06" });
check("o e-mail fica livre para novo cadastro", reuse.status === 200 || reuse.status === 201, `status=${reuse.status}`);

// --- 10. Paginas que o proprio servidor escreve: idioma do app ou do navegador
const page = async (path, acceptLanguage) => {
  const r = await fetch(BASE + path, { headers: acceptLanguage ? { "accept-language": acceptLanguage } : {} });
  return (/<html lang="(\w+)"/.exec(await r.text()) ?? [])[1];
};
const langs = await Promise.all([
  page("/join/ABCD1234", "fr-CA,fr;q=0.9"), page("/join/ABCD1234", "ja"), page("/join/ABCD1234?lang=es", "fr"),
  page("/api/v1/auth/reset-password?token=x", "pt-BR"), page("/api/v1/auth/reset-password?token=x&lang=en", "pt-BR"),
]);
check("convite e pagina de senha no idioma certo (fr, en, es, pt, en)", langs.join() === "fr,en,es,pt,en", langs.join());
const short = await api("/api/v1/auth/register", { method: "POST", body: { fullName: "X", email: emailOf("short"), password: "1234567", confirmPassword: "1234567", acceptedTermsVersion: "2026-12-06", birthYear: 1985 } });
check("senha curta → codigo PASSWORD_TOO_SHORT (o app traduz)", short.status === 400 && short.json?.code === "PASSWORD_TOO_SHORT", `${short.status} ${short.json?.code}`);

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} passed`);
console.log(`CLEANUP_EMAILS=${["admin", "adult", "solo", "late", "trial"].map(emailOf).join(",")}`);
process.exit(passed === results.length ? 0 : 1);
