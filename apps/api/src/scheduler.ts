import { prisma } from "./db.js";
import { ROLE, STATUS } from "./services/familyService.js";
import { adherenceTodayFor, getManagerUserIds } from "./services/elderService.js";
import { claimOnce } from "./services/claimService.js";
import { alertDeadBatteryTravelers, announceStartedTrips } from "./routes/trips.js";
import { dueDoses, isWithinCatchUp, localMinutesBetween } from "./lib/dueTimes.js";
import { AUDIT_ACTION } from "./services/auditService.js";
import { pushToUser, pushToUsers } from "./services/pushService.js";
import { emitToUsers } from "./realtime.js";
import { localParts, localDayStartUtc, resolveTimeZone, DEFAULT_TZ } from "./lib/localTime.js";
import { allUserTimeZones } from "./services/timeZoneService.js";
import { maybeRunRetention } from "./services/retentionService.js";
import { sweepSilentChildren } from "./services/parentalService.js";

/**
 * Elder-care scheduler: a single in-process 60s ticker (this API runs as one
 * container — no distributed locking needed; if that ever changes, gate this
 * behind a leader election). Everything is push-based so it works with the
 * elder's/caregiver's app closed:
 *
 *  1. Medication reminders — a push to the elder at each configured HH:mm.
 *  2. Check-in reminder    — a push to the elder at ELDER_CHECKIN_REMINDER
 *     (default 09:00 local) if they haven't checked in today.
 *  3. Inactivity alert     — a push to the caregivers at ELDER_INACTIVITY_ALERT
 *     (default 14:00 local) if the elder STILL hasn't checked in.
 *
 *  4. Trip start          — members are told (and their phones start sharing)
 *     when a trip scheduled for later begins.
 *
 * Times are local to the PERSON the reminder is about (the elder), in the zone the
 * phone reported (services/timeZoneService; env ELDER_TZ when unknown). One read
 * of every known zone per tick, then elders/medications are grouped by zone.
 * Each tick covers every
 * minute since the previous one (lib/dueTimes), and "already sent" lives in the
 * database (claimOnce), so neither timer drift nor a restart loses or repeats one.
 * Disable entirely with ELDER_SCHEDULER=off (e.g. in tests).
 */

const REMINDER_HHMM = normalizeHhmm(process.env.ELDER_CHECKIN_REMINDER, "09:00");
const ALERT_HHMM = normalizeHhmm(process.env.ELDER_INACTIVITY_ALERT, "14:00");
const TICK_MS = 60_000;

/** How far back a tick (or a restart) looks for doses it missed. */
const DOSE_CATCH_UP_MS = 15 * 60_000;
/** Check-in reminder and inactivity alert are still useful hours later. */
const CHECK_IN_CATCH_UP_MIN = 4 * 60;

let lastTickAt: Date | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

function normalizeHhmm(raw: string | undefined, fallback: string): string {
  return raw && /^\d{2}:\d{2}$/.test(raw.trim()) ? raw.trim() : fallback;
}

/** Elder-role members with a real account (userId), deduped. */
async function elderUserIds(): Promise<string[]> {
  const rows = await prisma.family_members.findMany({
    where: { Role: ROLE.elder, Status: STATUS.active, UserId: { not: null } },
    select: { UserId: true },
  });
  return [...new Set(rows.map((r) => r.UserId!).filter(Boolean))];
}

/** Quem ja fez check-in hoje, entre estes idosos: UMA consulta para todos. Antes
 *  era uma por idoso, em serie: com 100 mil idosos a passada nao cabia no minuto. */
async function checkedInToday(elderUserIds: string[], since: Date): Promise<Set<string>> {
  const done = new Set<string>();
  // Lotes: o PostgreSQL aceita no maximo 32.767 parametros por consulta.
  for (let i = 0; i < elderUserIds.length; i += 5_000) {
    const rows = await prisma.audit_logs.findMany({
      where: {
        ActorUserId: { in: elderUserIds.slice(i, i + 5_000) },
        Action: AUDIT_ACTION.ElderCheckIn,
        CreatedAt: { gte: since },
      },
      select: { ActorUserId: true },
    });
    for (const r of rows) done.add(r.ActorUserId);
  }
  return done;
}

async function tickMedications(since: Date, now: Date, zones: Map<string, string>): Promise<void> {
  const meds = await prisma.medication_reminders.findMany({ where: { IsActive: true } });
  // Cada remedio toca no horario LOCAL do idoso: agrupa por fuso e usa os minutos
  // daquele fuso (a lista de minutos e calculada uma vez por fuso, nao por remedio).
  const byZone = new Map<string, typeof meds>();
  for (const m of meds) {
    const tz = resolveTimeZone(zones.get(m.ElderUserId));
    const group = byZone.get(tz);
    if (group) group.push(m);
    else byZone.set(tz, [m]);
  }
  for (const [tz, group] of byZone) {
    const minutes = localMinutesBetween(since, now, tz);
    if (minutes.length === 0) continue;
    for (const { med, hhmm, date } of dueDoses(group, minutes)) {
      // Already confirmed ("tomei"): reminding again invites a second dose.
      const taken = (await adherenceTodayFor(med.ElderUserId, undefined, tz)).some(
        (e) => e.medicationId === med.Id && e.time === hhmm,
      );
      if (taken || !(await claimOnce(`med:${med.Id}:${date}:${hhmm}`, med.ElderUserId, "Elder"))) continue;
      void pushToUser(med.ElderUserId, {
        title: "💊 Hora do remédio",
        body: med.Dosage ? `${med.Name} — ${med.Dosage}` : med.Name,
        data: { type: "elder-medication", medicationId: med.Id, time: hhmm },
        highPriority: true,
      });
    }
  }
}

/** Check-in reminder / inactivity alert window for a given local "HH:mm". */
function checkInPhase(hhmm: string): "alert" | "reminder" | null {
  if (isWithinCatchUp(hhmm, ALERT_HHMM, CHECK_IN_CATCH_UP_MIN)) return "alert";
  // Once the family is being alerted, the late reminder adds nothing.
  if (isWithinCatchUp(hhmm, REMINDER_HHMM, CHECK_IN_CATCH_UP_MIN)) return "reminder";
  return null;
}

async function tickCheckIns(now: Date, zones: Map<string, string>): Promise<void> {
  // Barato: so consulta os idosos se ALGUM fuso conhecido esta na janela agora.
  const known = new Set<string>([DEFAULT_TZ, ...zones.values()]);
  if (![...known].some((tz) => checkInPhase(localParts(now, tz).hhmm))) return;

  const byZone = new Map<string, string[]>();
  for (const id of await elderUserIds()) {
    const tz = resolveTimeZone(zones.get(id));
    const group = byZone.get(tz);
    if (group) group.push(id);
    else byZone.set(tz, [id]);
  }

  for (const [tz, ids] of byZone) {
    const { date, hhmm } = localParts(now, tz);
    const phase = checkInPhase(hhmm);
    if (!phase) continue;
    const isAlert = phase === "alert";
    const keyOf = (elderId: string) => `${isAlert ? "inactivity-alert" : "checkin-reminder"}:${elderId}:${date}`;
    const pending = ids.filter((id) => !settledToday.has(keyOf(id)));
    const done = await checkedInToday(pending, localDayStartUtc(now, tz));
    for (const elderId of pending) {
      const key = keyOf(elderId);
      if (done.has(elderId)) continue;
      const mine = await claimOnce(key, elderId, "Elder");
      settledToday.add(key);
      if (!mine) continue;

      if (!isAlert) {
        void pushToUser(elderId, {
          title: "💚 Como você está hoje?",
          body: "Toque para avisar sua família de que está tudo bem.",
          data: { type: "elder-check-in-reminder" },
        });
        continue;
      }

      const managers = await getManagerUserIds(elderId);
      if (managers.length === 0) continue;
      const elder = await prisma.users.findFirst({ where: { Id: elderId }, select: { FullName: true } });
      emitToUsers(managers, "ElderInactivityAlert", { elderUserId: elderId });
      void pushToUsers(managers, {
        title: "⚠️ Sem sinal hoje",
        body: `${elder?.FullName ?? "Seu familiar"} ainda não confirmou que está bem hoje. Que tal ligar?`,
        data: { type: "elder-inactivity", elderUserId: elderId },
        highPriority: true,
      });
    }
  }
}

/** Notices already settled today: saves a query per elder per minute. The
 *  truth is claimOnce; losing this set on restart is harmless. Keys carry the
 *  elder's LOCAL date, so the set is cleared on the UTC day change (zones differ
 *  by up to a day; an early clear only costs one claimOnce query). */
const settledToday = new Set<string>();
let settledDate = "";

const SILENCE_SWEEP_EVERY_MS = 15 * 60_000;
let lastSilenceSweepAt = 0;

async function tick(): Promise<void> {
  const now = new Date();
  const since = new Date(Math.max(lastTickAt?.getTime() ?? 0, now.getTime() - DOSE_CATCH_UP_MS));
  const utcDate = now.toISOString().slice(0, 10);
  if (settledDate !== utcDate) {
    settledToday.clear();
    settledDate = utcDate;
  }
  // UMA leitura de todos os fusos por volta. Se falhar, pula medicamentos e
  // check-ins: avisar no fuso errado queimaria a chave de "ja enviei" e o aviso
  // certo sairia em dobro depois.
  let zones: Map<string, string> | null = null;
  try {
    zones = await allUserTimeZones();
  } catch (err) {
    console.error("[elder] leitura dos fusos falhou:", err instanceof Error ? err.message : err);
  }
  // Independentes: um erro num nao pode calar os outros, nem ficar invisivel.
  // `lastTickAt` so avanca se os remedios foram processados: numa queda do banco
  // a proxima volta refaz os minutos perdidos (claimOnce impede repeticao).
  try {
    if (zones) {
      await tickMedications(since, now, zones);
      lastTickAt = now;
    }
  } catch (err) {
    console.error("[elder] lembretes de remedio falharam:", err instanceof Error ? err.message : err);
  }
  try {
    if (zones) await tickCheckIns(now, zones);
  } catch (err) {
    console.error("[elder] check-in/inatividade falhou:", err instanceof Error ? err.message : err);
  }
  try {
    await announceStartedTrips(now);
  } catch (err) {
    console.error("[trips] aviso de inicio falhou:", err instanceof Error ? err.message : err);
  }
  try {
    await alertDeadBatteryTravelers(now);
  } catch (err) {
    console.error("[trips] aviso de bateria falhou:", err instanceof Error ? err.message : err);
  }
  // Tarefas de ciclo de vida (A2): independentes entre si e do tick acima — uma
  // falha numa nao impede as outras.
  try {
    if (Date.now() - lastSilenceSweepAt >= SILENCE_SWEEP_EVERY_MS) {
      lastSilenceSweepAt = Date.now();
      const r = await sweepSilentChildren();
      if (r.alerted > 0) console.info("[silence]", JSON.stringify(r));
    }
  } catch (err) {
    console.error("[silence] varredura falhou:", err instanceof Error ? err.message : err);
  }
  await maybeRunRetention(); // ja trata os proprios erros
}

export function startElderScheduler(): void {
  if (process.env.ELDER_SCHEDULER?.trim().toLowerCase() === "off") return;
  if (timer) return;
  timer = setInterval(tick, TICK_MS);
  // unref so tests / graceful shutdowns aren't held open by the interval.
  timer.unref?.();
}

export function stopElderScheduler(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
