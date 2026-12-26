// e2e dos modos fora do infantil: viajante, idoso e dois adultos que dividem
// localizacao (cada um pelo proprio aceite). Contas descartaveis @test.local.
//
//   E2E_BASE=https://... node scripts/e2e-modes.mjs            (rapido)
//   E2E_BASE=https://... node scripts/e2e-modes.mjs --scheduler (+ ~4 min: trajeto
//     agendado comecando sozinho; mantem a API acordada)
const BASE = process.env.E2E_BASE ?? "http://127.0.0.1:3000";
const WITH_SCHEDULER = process.argv.includes("--scheduler");
const STAMP = Date.now();
const results = [];
const emails = [];

function check(name, cond, extra = "") {
  results.push({ name, ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${!cond && extra !== "" ? " — " + extra : ""}`);
}
const section = (t) => console.log(`\n== ${t}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Queda de DNS/rede da maquina de teste nao e falha do produto: tenta de novo. */
async function fetchRetry(url, init, left = 3) {
  try { return await fetch(url, init); } catch (e) { if (!left) throw e; await sleep(3000); return fetchRetry(url, init, left - 1); }
}

async function api(path, { method = "GET", token, body } = {}) {
  const res = await fetchRetry(BASE + path, {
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

async function user(tag, birthYear = 1985) {
  const email = `wardyou-e2e-modes-${tag}-${STAMP}@test.local`;
  const password = "E2e!Modes12345";
  const r = await api("/api/v1/auth/register", {
    method: "POST",
    body: { fullName: `Modes ${tag}`, email, password, confirmPassword: password, acceptedTermsVersion: "2026-12-06", birthYear },
  });
  if (r.status !== 200 && r.status !== 201) throw new Error(`register ${tag}: ${r.status} ${JSON.stringify(r.json)}`);
  emails.push(email);
  return { userId: r.json.userId, token: r.json.accessToken };
}
const post = (path, u, body = {}) => api(path, { method: "POST", token: u.token, body });
const get = (path, u) => api(path, { token: u.token });
const put = (path, u, body) => api(path, { method: "PUT", token: u.token, body });
const ok = (r) => r.status >= 200 && r.status < 300;
const iso = (msFromNow) => new Date(Date.now() + msFromNow).toISOString();

async function newFamily(admin, name) {
  const fam = (await post("/api/v1/families", admin, { name })).json;
  return fam;
}
async function joinAs(admin, fam, u, role) {
  await post("/api/v1/families/join", u, { inviteCode: fam.inviteCode });
  const row = (await get("/api/v1/families/members", admin)).json.find((m) => m.userId === u.userId);
  return post(`/api/v1/families/${fam.id}/members/${row.id}/approve`, admin, { role });
}
async function tripWith(owner, others, opts = {}, join = {}) {
  const trip = (await post("/api/v1/travels", owner, { name: "Modes trip", type: "group", ...opts })).json;
  const inv = (await post(`/api/v1/travels/${trip.id}/invites`, owner)).json;
  for (const o of others) await post(`/api/v1/travels/invites/${inv.inviteCode}/accept`, o, { consent: true, ...join });
  return trip;
}
const SP = { latitude: -23.55, longitude: -46.63 };

// ============================================================ VIAJANTE
section("Modo viajante: trajeto agendado");
const [ana, bia, caio, dudu] = await Promise.all(["ana", "bia", "caio", "dudu"].map((t) => user(t)));

const future = await tripWith(ana, [bia], { startsAt: iso(3 * 3600_000), endsAt: iso(6 * 3600_000) });
check("trajeto futuro nasce como 'nao comecou'", future.hasStarted === false && future.isSharing === false, JSON.stringify(future));
const early = await post(`/api/v1/travels/${future.id}/location`, ana, SP);
check("posicao antes da hora -> 409 TripNotStarted", early.status === 409 && early.json?.code === "TripNotStarted", `${early.status} ${early.json?.code}`);
const futureMap = (await get(`/api/v1/travels/${future.id}/map`, bia)).json;
check("mapa do futuro nao mostra ninguem", futureMap?.members?.every((m) => m.latitude == null), JSON.stringify(futureMap).slice(0, 160));
const earlySos = (await post("/api/v1/sos", ana, { sendLocation: true, ...SP })).json;
check("SOS antes do trajeto comecar NAO vai para o companheiro", !(await get("/api/v1/sos/incoming", bia)).json.some((s) => s.id === earlySos.id));
await put(`/api/v1/sos/${earlySos.id}/close`, ana);
await post(`/api/v1/travels/${future.id}/close`, ana);

section("Modo viajante: trajeto em andamento");
const live = await tripWith(ana, [bia], {}, { shareBatteryStatus: false });
check("trajeto de agora ja comeca compartilhando", live.hasStarted === true && live.isSharing === true, JSON.stringify(live));
check("quem criou transmite", (await post(`/api/v1/travels/${live.id}/location`, ana, { ...SP, batteryLevel: 77 })).status === 201);
check("companheiro transmite", (await post(`/api/v1/travels/${live.id}/location`, bia, { ...SP, batteryLevel: 12 })).status === 201);
const lm = (await get(`/api/v1/travels/${live.id}/map`, ana)).json.members;
const find = (u) => lm.find((m) => m.userId === u.userId);
check("cada um ve o outro no mapa", find(bia)?.latitude === SP.latitude);
check("bateria de quem NAO aceitou compartilhar fica fora", find(bia)?.batteryLevel == null, String(find(bia)?.batteryLevel));
const lb = (await get(`/api/v1/travels/${live.id}/map`, bia)).json.members.find((m) => m.userId === ana.userId);
check("bateria de quem aceitou aparece", lb?.batteryLevel === 77, String(lb?.batteryLevel));
check("estranho nao ve o trajeto", (await get(`/api/v1/travels/${live.id}/map`, caio)).status === 404);
const noConsent = await post(`/api/v1/travels/invites/${(await post(`/api/v1/travels/${live.id}/invites`, ana)).json.inviteCode}/accept`, caio, {});
check("entrar sem aceitar o compartilhamento -> 400", noConsent.status === 400 && noConsent.json?.code === "TRIP_CONSENT_REQUIRED");

section("Modo viajante: SOS para companheiro que nao e da familia");
const sos = (await post("/api/v1/sos", ana, { sendLocation: true, ...SP })).json;
const inc = (await get("/api/v1/sos/incoming", bia)).json.find((s) => s.id === sos.id);
check("companheiro ve o SOS com posicao", inc && inc.latitude === SP.latitude && !!inc.triggeredByName, JSON.stringify(inc ?? null));
check("...sem o telefone", inc?.triggeredByPhone === null);
check("estranho nao ve o SOS", !(await get("/api/v1/sos/incoming", caio)).json.some((s) => s.id === sos.id));
check("estranho nao responde ao SOS -> 404", (await put(`/api/v1/sos/${sos.id}/acknowledge`, caio)).status === 404);
check("tela do companheiro nao oferece encerrar", inc?.canClose === false);
check("companheiro NAO encerra o SOS do outro -> 404", (await put(`/api/v1/sos/${sos.id}/close`, bia)).status === 404);
check("companheiro responde 'estou indo'", ok(await put(`/api/v1/sos/${sos.id}/acknowledge`, bia)));
const act = (await get("/api/v1/sos/active", ana)).json.find((s) => s.id === sos.id);
check("quem pediu socorro ve quem esta indo", act?.acknowledged === true && act?.acknowledgedByUserId === bia.userId);
check("quem pediu socorro encerra", ok(await put(`/api/v1/sos/${sos.id}/close`, ana)));
check("encerrado some da tela do companheiro", !(await get("/api/v1/sos/incoming", bia)).json.some((s) => s.id === sos.id));

section("Modo viajante: quem desligou alerta, quem saiu, fim do trajeto");
const quiet = await tripWith(ana, [dudu], {}, { receiveSosAlerts: false });
const sos2 = (await post("/api/v1/sos", ana, { sendLocation: true, ...SP })).json;
check("quem desligou 'receber SOS' nao recebe", !(await get("/api/v1/sos/incoming", dudu)).json.some((s) => s.id === sos2.id));
check("quem deixou ligado recebe", (await get("/api/v1/sos/incoming", bia)).json.some((s) => s.id === sos2.id));
await post(`/api/v1/travels/${live.id}/leave`, bia);
check("saiu do trajeto: para de ver o SOS", !(await get("/api/v1/sos/incoming", bia)).json.some((s) => s.id === sos2.id));
check("saiu do trajeto: perde o mapa", (await get(`/api/v1/travels/${live.id}/map`, bia)).status === 404);
check("saiu do trajeto: nao transmite mais", !ok(await post(`/api/v1/travels/${live.id}/location`, bia, SP)));
await put(`/api/v1/sos/${sos2.id}/close`, ana);
await post(`/api/v1/travels/${quiet.id}/close`, ana);
const afterEnd = await post(`/api/v1/travels/${quiet.id}/location`, ana, SP);
check("trajeto encerrado nao aceita posicao", !ok(afterEnd), String(afterEnd.status));

// ============================================================ IDOSO
section("Modo idoso: vinculo e remedios");
const [filha, vo, primo] = await Promise.all([user("filha"), user("vo", 1945), user("primo")]);
const famElder = await newFamily(filha, "Modes Idoso");
check("aprovar idoso", ok(await joinAs(filha, famElder, vo, "elder")));
await joinAs(filha, famElder, primo, "member");
const elders = (await get("/api/v1/elder/elders", filha)).json;
check("cuidador ve o idoso na lista", elders?.some((e) => (e.userId ?? e.elderUserId) === vo.userId), JSON.stringify(elders).slice(0, 200));
const medPath = `/api/v1/elder/${vo.userId}/medications`;
const setMeds = (medications, who = filha) => put(medPath, who, { medications });
check("horario invalido -> 400", (await setMeds([{ name: "X", times: ["8h"], daysOfWeek: 127 }])).status === 400);
check("quem nao cuida nao edita remedio", !ok(await setMeds([{ name: "X", times: ["08:00"], daysOfWeek: 127 }], primo)));
const noHealth = await setMeds([{ name: "Losartana", times: ["08:00"], daysOfWeek: 127 }]);
check("sem o idoso autorizar os dados de saude -> 403", noHealth.status === 403 && noHealth.json?.code === "ELDER_CONSENT_REQUIRED", `${noHealth.status} ${noHealth.json?.code}`);
const forceHealth = await post(`/api/v1/families/${famElder.id}/members/${vo.userId}/consent`, filha, { type: "HealthData", version: "e2e" });
check("cuidador NAO autoriza em nome do idoso", !ok(forceHealth), String(forceHealth.status));
check("idoso autoriza no proprio aparelho", ok(await post("/api/v1/consents/HealthData/accept", vo, { version: "e2e" })));
check("cadastra remedio", ok(await setMeds([{ name: "Losartana", dosage: "50 mg", times: ["08:00", "20:00"], daysOfWeek: 0 }])));
const mine = (await get("/api/v1/elder/medications/my", vo)).json;
const med = mine[0];
check("idoso ve o remedio no proprio aparelho", mine.length === 1 && med.name === "Losartana");
check("nenhum dia marcado = todos os dias", med.daysOfWeek === 127, String(med.daysOfWeek));
check("idoso marca 'tomei'", ok(await post(`/api/v1/elder/medications/${med.id}/taken`, vo, { time: "08:00" })));
check("horario que nao existe no remedio e recusado", !ok(await post(`/api/v1/elder/medications/${med.id}/taken`, vo, { time: "03:33" })));
check("outra pessoa nao marca pelo idoso", !ok(await post(`/api/v1/elder/medications/${med.id}/taken`, primo, { time: "08:00" })));
const adh = async (who, path = `/api/v1/elder/${vo.userId}/adherence`) => (await get(path, who)).json ?? [];
const took = (rows) => Array.isArray(rows) && rows.some((r) => r.medicationId === med.id && r.time === "08:00");
check("cuidador ve a dose tomada", took(await adh(filha)));
await setMeds([
  { id: med.id, name: "Losartana", dosage: "100 mg", times: ["08:00", "21:00"], daysOfWeek: 127 },
  { name: "Vitamina D", times: ["12:00"], daysOfWeek: 1 },
]);
const after = (await get(medPath, filha)).json;
check("editar mantem o remedio (mesmo id) e grava a mudanca", after.find((m) => m.id === med.id)?.dosage === "100 mg" && after.length === 2);
check("...e o 'tomei' de hoje continua valendo", took(await adh(filha)));
await setMeds([{ name: "Vitamina D", times: ["12:00"], daysOfWeek: 1 }]);
check("remover remedio tira da lista", (await get(medPath, vo)).json.length === 1);
check("quem nao cuida nao le os remedios", !ok(await get(medPath, primo)));

section("Modo idoso: 'estou bem' e SOS");
const before = (await get(`/api/v1/elder/${vo.userId}/check-in`, filha)).json;
check("sem check-in ainda", before && !(before.checkedInToday ?? before.hasCheckedInToday), JSON.stringify(before));
check("idoso avisa que esta bem", ok(await post("/api/v1/elder/check-in", vo, { note: "tudo certo" })));
const afterCi = (await get(`/api/v1/elder/${vo.userId}/check-in`, filha)).json;
check("cuidador ve o check-in", !!(afterCi.checkedInToday ?? afterCi.hasCheckedInToday), JSON.stringify(afterCi));
const hist = await get(`/api/v1/elder/${vo.userId}/check-in/history?days=7`, filha);
check("historico de check-ins", ok(hist) && JSON.stringify(hist.json).length > 5);
check("quem nao cuida nao ve o check-in", !ok(await get(`/api/v1/elder/${vo.userId}/check-in`, primo)));
const sosVo = (await post("/api/v1/sos", vo, { familyId: famElder.id, sendLocation: true, ...SP })).json;
check("SOS do idoso chega ao cuidador", (await get("/api/v1/sos/incoming", filha)).json.some((s) => s.id === sosVo.id));
await put(`/api/v1/sos/${sosVo.id}/acknowledge`, filha);
check("tela do cuidador oferece encerrar", (await get("/api/v1/sos/incoming", filha)).json.find((s) => s.id === sosVo.id)?.canClose === true);
check("cuidador pode encerrar o SOS do idoso", ok(await put(`/api/v1/sos/${sosVo.id}/close`, filha)));
const semGps = (await post("/api/v1/sos", vo, { familyId: famElder.id, sendLocation: false })).json;
const visto = async () => (await get("/api/v1/sos/incoming", filha)).json.find((s) => s.id === semGps.id);
check("SOS sem GPS chega mesmo assim", (await visto())?.latitude === null);
check("outra pessoa nao anexa posicao ao SOS -> 404", (await post(`/api/v1/sos/${semGps.id}/location`, primo, { ...SP, at: Date.now() })).status === 404);
check("posicao que chega depois entra no alerta", (await post(`/api/v1/sos/${semGps.id}/location`, vo, { ...SP, at: Date.now() })).status === 204 && (await visto())?.latitude === SP.latitude);
await put(`/api/v1/sos/${semGps.id}/close`, vo);
check("SOS encerrado nao aceita posicao -> 409", (await post(`/api/v1/sos/${semGps.id}/location`, vo, { ...SP, at: Date.now() })).status === 409);
const semGps2 = (await post("/api/v1/sos", vo, { familyId: famElder.id, sendLocation: false })).json;
const visto2 = async () => (await get("/api/v1/sos/incoming", filha)).json.find((s) => s.id === semGps2.id);
await post("/api/v1/locations", vo, { ...SP, capturedAt: iso(-20 * 60_000) });
check("leitura antiga do GPS NAO vira o lugar do SOS", (await visto2())?.latitude === null);
await post("/api/v1/locations", vo, SP);
check("posicao do segundo plano entra no SOS sem lugar", (await visto2())?.latitude === SP.latitude);
await put(`/api/v1/sos/${semGps2.id}/close`, vo);

const pin = async (viewer, target) => (await get("/api/v1/families/map", viewer)).json?.find((m) => m.userId === target.userId);
const share = (u) => post("/api/v1/consents/LocationSharing/accept", u, { version: "e2e" });
const unshare = (u) => post("/api/v1/consents/LocationSharing/revoke", u);
const beat = (u, lat) => post("/api/v1/locations", u, { latitude: lat, longitude: -46.6, accuracyMeters: 10, batteryLevel: 55 });

await beat(vo, -23.1);
check("idoso que nao aceitou nao aparece no mapa", (await pin(filha, vo))?.latitude == null);
await share(vo);
await beat(vo, -23.1);
check("idoso que aceitou aparece para o cuidador", (await pin(filha, vo))?.latitude === -23.1);

// ============================================================ DOIS ADULTOS
section("Dois adultos: cada um decide por si");
const [mae, pai, fora] = await Promise.all([user("mae"), user("pai"), user("fora")]);
const fam2 = await newFamily(mae, "Modes Casal");
check("segundo adulto entra como responsavel", ok(await joinAs(mae, fam2, pai, "guardian")));
await beat(mae, -23.2);
await beat(pai, -23.3);
check("sem aceite, ninguem ve ninguem", (await pin(mae, pai))?.latitude == null && (await pin(pai, mae))?.latitude == null);
check("cada um ve a propria posicao", (await pin(mae, mae))?.latitude === -23.2);
const force = await post(`/api/v1/families/${fam2.id}/members/${pai.userId}/consent`, mae, { type: "LocationSharing", version: "e2e" });
check("um NAO aceita em nome do outro -> 403", force.status === 403 && force.json?.code === "ADULT_OWN_CONSENT_REQUIRED", `${force.status} ${force.json?.code}`);
await share(pai);
await beat(pai, -23.31);
check("so o pai aceitou: a mae ve o pai", (await pin(mae, pai))?.latitude === -23.31);
check("...mas o pai ainda nao ve a mae", (await pin(pai, mae))?.latitude == null);
await share(mae);
await beat(mae, -23.21);
check("os dois aceitaram: um ve o outro", (await pin(pai, mae))?.latitude === -23.21 && (await pin(mae, pai))?.latitude === -23.31);
const pinPai = await pin(mae, pai);
check("...com a bateria", pinPai?.batteryLevel === 55, String(pinPai?.batteryLevel));
check("quem nao e da familia nao ve nada", !((await get("/api/v1/families/map", fora)).json ?? []).some?.((m) => [mae.userId, pai.userId].includes(m.userId)));
await unshare(pai);
check("pai parou de compartilhar: some para a mae na hora", (await pin(mae, pai))?.latitude == null);
check("...e a mae continua visivel para o pai", (await pin(pai, mae))?.latitude === -23.21);
await share(pai);
await beat(pai, -23.32);
check("religar volta a mostrar", (await pin(mae, pai))?.latitude === -23.32);

// ============================================================ SAIR / REMOVER
section("Sair da familia e ser removido");
const del = (path, u) => api(path, { method: "DELETE", token: u.token });
const memberOf = async (admin, fam, u) =>
  ((await get(`/api/v1/families/${fam.id}`, admin)).json?.members ?? []).find((m) => m.userId === u.userId);
const [tia, menor] = await Promise.all([user("tia"), user("menor", 2015)]);
check("adulto entra como membro", ok(await joinAs(mae, fam2, tia, "member")));
const kids = (await get("/api/v1/parental/children", mae)).json ?? [];
check("adulto com papel membro NAO e tratado como crianca", !kids.some((k) => k.userId === tia.userId), JSON.stringify(kids.map((k) => k.role)));
const polTia = await get(`/api/v1/parental/children/${tia.userId}/policy`, mae);
check("...nem da para por limite no celular dele -> 403", polTia.status === 403, String(polTia.status));
check("...e o celular dele nao recebe bloqueio", (await get("/api/v1/parental/my-status", tia)).json?.hasPolicy === false);
await share(tia);
await beat(tia, -23.4);
check("mae ve a tia no mapa", (await pin(mae, tia))?.latitude === -23.4);
check("quem nao e admin nao remove ninguem -> 403", (await del(`/api/v1/families/${fam2.id}/members/${(await memberOf(mae, fam2, tia))?.id}`, pai)).status === 403);
check("adulto sai sozinho da familia", (await post(`/api/v1/families/${fam2.id}/leave`, tia)).status === 204);
check("...e a familia para de ve-lo", (await pin(mae, tia)) === undefined);
check("...e ele para de ver a familia", !((await get("/api/v1/families/map", tia)).json ?? []).some?.((m) => m.userId === mae.userId));
check("...e nao consegue sair duas vezes", (await post(`/api/v1/families/${fam2.id}/leave`, tia)).status === 404);

const parental = { parentalConsent: { accepted: true, textVersion: "2026-12-06" } };
const codigo = (await get(`/api/v1/families/${fam2.id}/invites/current?role=child`, mae)).json;
await post("/api/v1/families/join", menor, { inviteCode: codigo.inviteCode, role: "child" });
const pend = await memberOf(mae, fam2, menor);
check("crianca aprovada", ok(await post(`/api/v1/families/${fam2.id}/members/${pend?.id}/approve`, mae, { role: "child", ...parental })));
check("celular da crianca tem regras", (await get("/api/v1/parental/my-status", menor)).json?.hasPolicy === true);
const fuga = await post(`/api/v1/families/${fam2.id}/leave`, menor);
check("crianca NAO sai sozinha -> 403", fuga.status === 403 && fuga.json?.code === "CHILD_CANNOT_LEAVE", `${fuga.status} ${fuga.json?.code}`);
check("responsavel (nao admin) sai: ainda fica a admin", (await post(`/api/v1/families/${fam2.id}/leave`, pai)).status === 204);
const presa = await post(`/api/v1/families/${fam2.id}/leave`, mae);
check("unica responsavel com crianca NAO sai -> 409", presa.status === 409 && presa.json?.code === "LAST_GUARDIAN", `${presa.status} ${presa.json?.code}`);
check("admin remove a crianca", (await del(`/api/v1/families/${fam2.id}/members/${pend.id}`, mae)).status === 204);
check("...e o celular dela fica livre", (await get("/api/v1/parental/my-status", menor)).json?.hasPolicy === false);
check("...e ela sai da lista de criancas", !((await get("/api/v1/parental/children", mae)).json ?? []).some((k) => k.userId === menor.userId));
check("...e o responsavel perde o acesso aos apps dela -> 403", (await get(`/api/v1/parental/children/${menor.userId}/apps`, mae)).status === 403);
check("...e o perfil dela volta ao inicio", (await get("/api/v1/profile/me", menor)).json?.appProfile === "onboarding");
check("ultima pessoa pode sair", (await post(`/api/v1/families/${fam2.id}/leave`, mae)).status === 204);

// ============================================================ AGENDADOR
if (WITH_SCHEDULER) {
  section("Agendador: trajeto que comeca sozinho e lembrete de remedio");
  const soon = await tripWith(caio, [dudu], { startsAt: iso(90_000 + 5 * 60_000), endsAt: iso(3600_000 * 2) });
  check("ainda nao comecou", soon.hasStarted === false, soon.startsAt);
  // Horario local DO IDOSO, 2 minutos a frente; o aparelho dele diz que esta em Toquio.
  const tel = (await post("/api/v1/devices", vo, { deviceName: "E2E idoso", platform: "Android" })).json;
  await api("/api/v1/devices/locale", { method: "PUT", token: vo.token, body: { deviceId: tel.id, pushLanguage: "en", timeZone: "Asia/Tokyo" } });
  const hhmm = new Intl.DateTimeFormat("pt-BR", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(Date.now() + 2 * 60_000));
  await setMeds([{ name: "Remedio agendado", times: [hhmm], daysOfWeek: 127 }]);
  const until = new Date(soon.startsAt).getTime() + 75_000;
  while (Date.now() < until) {
    await api("/health").catch(() => {}); // so para manter acordada
    await sleep(15_000);
  }
  const started = (await get(`/api/v1/travels/${soon.id}`, dudu)).json;
  check("na hora marcada o trajeto comeca", started.hasStarted === true && started.isSharing === true, JSON.stringify(started));
  check("...e passa a aceitar posicao", (await post(`/api/v1/travels/${soon.id}/location`, dudu, SP)).status === 201);
  console.log(`CONFERIR_AUDITORIA trip=${soon.id} elder=${vo.userId} hora=${hhmm}`);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) console.log("FALHAS:\n" + failed.map((f) => " - " + f.name).join("\n"));
console.log("CLEANUP_EMAILS=" + emails.join(","));
process.exit(failed.length ? 1 : 0);
