// Prova da retencao (D8) contra um Postgres REAL: monta linhas "velhas" e
// "novas", roda runRetention e confere o que sumiu e o que ficou.
//
//   cd apps/api && npm run build && node --env-file=.env.local scripts/e2e-retention.mjs
//
// SO EM BANCO LOCAL: runRetention expurga o banco INTEIRO, nao so as linhas
// deste teste. O script recusa qualquer DATABASE_URL que nao seja localhost.
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) {
  console.error("RECUSADO: DATABASE_URL nao e localhost. Este teste expurga o banco inteiro.");
  process.exit(2);
}

const { prisma } = await import("../dist/db.js");
const { runRetention } = await import("../dist/services/retentionService.js");

const results = [];
const check = (name, cond, extra = "") => {
  results.push(!!cond);
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? " — " + extra : ""}`);
};

const DAY = 24 * 60 * 60_000;
const now = new Date();
const ago = (d) => new Date(now.getTime() - d * DAY);

const user = await prisma.users.findFirst({ select: { Id: true } });
if (!user) {
  console.error("Nenhum usuario no banco: rode um e2e antes (ex.: e2e-launch).");
  process.exit(2);
}
const uid = user.Id;

async function loc(days) {
  const id = randomUUID();
  await prisma.location_events.create({
    data: { Id: id, UserId: uid, Latitude: -23.5, Longitude: -46.6, SourceType: 0, CapturedAt: ago(days), ReceivedAt: ago(days) },
  });
  return id;
}
async function sos(days, locationEventId) {
  const id = randomUUID();
  await prisma.sos_events.create({
    data: { Id: id, TriggeredByUserId: uid, LocationEventId: locationEventId, Status: 2, TriggeredAt: ago(days), ClosedAt: ago(days) },
  });
  return id;
}

const old = await loc(40);          // posicao comum velha: some
const fresh = await loc(5);         // posicao recente: fica
const sosRecentLoc = await loc(100); // posicao de SOS de 100 dias: fica (historico do alerta)
const sosRecent = await sos(100, sosRecentLoc);
const sosAncientLoc = await loc(400); // posicao de SOS de 400 dias: SOS perde a posicao e ela some
const sosAncient = await sos(400, sosAncientLoc);

const r = await runRetention(now);
console.log("runRetention:", JSON.stringify(r));

const exists = async (id) => !!(await prisma.location_events.findUnique({ where: { Id: id }, select: { Id: true } }));
check("posicao comum com 40 dias e apagada", !(await exists(old)));
check("posicao de 5 dias fica", await exists(fresh));
check("posicao de SOS de 100 dias fica (historico do alerta)", await exists(sosRecentLoc));
const s1 = await prisma.sos_events.findUnique({ where: { Id: sosRecent } });
check("...e o SOS de 100 dias continua apontando para ela", s1?.LocationEventId === sosRecentLoc);
const s2 = await prisma.sos_events.findUnique({ where: { Id: sosAncient } });
check("SOS de 400 dias continua existindo, SEM posicao", !!s2 && s2.LocationEventId === null);
check("...e a posicao dele foi apagada", !(await exists(sosAncientLoc)));
const again = await runRetention(now);
check("idempotente: segunda rodada nao acha mais nada destas", again.sosLocationsReleased === 0);

// limpeza do que sobrou deste teste
await prisma.sos_events.deleteMany({ where: { Id: { in: [sosRecent, sosAncient] } } });
await prisma.location_events.deleteMany({ where: { Id: { in: [fresh, sosRecentLoc] } } });
await prisma.$disconnect();

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
