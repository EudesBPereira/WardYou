import { prisma } from "./db.js";
import { ROLE, STATUS } from "./services/familyService.js";
import { adherenceTodayFor, getManagerUserIds } from "./services/elderService.js";
import { claimOnce } from "./services/claimService.js";
import { alertDeadBatteryTravelers, announceStartedTrips } from "./routes/trips.js";
import { dueDoses, isWithinCatchUp, localMinutesBetween, type LocalMinute } from "./lib/dueTimes.js";
import { AUDIT_ACTION } from "./services/auditService.js";
import { pushToUser, pushToUsers } from "./services/pushService.js";
import { emitToUsers } from "./realtime.js";
import { localParts, localDayStartUtc } from "./lib/localTime.js";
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
 * Times are family-local (lib/localTime, env ELDER_TZ). Each tick covers every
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
async function checkedInToday(elderUserIds: string[]): Promise<Set<string>> {
  const done = new Set<string>();
  const since = localDayStartUtc();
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

async function tickMedications(minutes: LocalMinute[]): Promise<void> {
  if (minutes.length === 0) return;
  const meds = await prisma.medication_reminders.findMany({ where: { IsActive: true } });
  for (const { med, hhmm, date } of dueDoses(meds, minutes)) {
    // Already confirmed ("tomei"): reminding again invites a second dose.
    const taken = (await adherenceTodayFor(med.ElderUserId)).some((e) => e.medicationId === med.Id && e.time === hhmm);
    if (taken || !(await claimOnce(`med:${med.Id}:${date}:${hhmm}`, med.ElderUserId, "Elder"))) continue;
    void pushToUser(med.ElderUserId, {
      title: "💊 Hora do remédio",
      body: med.Dosage ? `${med.Name} — ${med.Dosage}` : med.Name,
      data: { type: "elder-medication", medicationId: med.Id, time: hhmm },
      highPriority: true,
    });
  }
}

async function tickCheckIns(hhmm: string, date: string): Promise<void> {
  const isAlert = isWithinCatchUp(hhmm, ALERT_HHMM, CHECK_IN_CATCH_UP_MIN);
  // Once the family is being alerted, the late reminder adds nothing.
  const isReminder = !isAlert && isWithinCatchUp(hhmm, REMINDER_HHMM, CHECK_IN_CATCH_UP_MIN);
  if (!isReminder && !isAlert) return;

  const keyOf = (elderId: string) => `${isAlert ? "inactivity-alert" : "checkin-reminder"}:${elderId}:${date}`;
  const pending = (await elderUserIds()).filter((id) => !settledToday.has(keyOf(id)));
  const done = await checkedInToday(pending);
  for (const elderId of pending) {
    const key = keyOf(elderId);
    if (done.has(elderId)) continue;
    const mine = await claimOnce(key, elderId, "Elder");
    settledToday.add(key);
    if (!mine) continue;

    if (isReminder) {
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

/** Notices already settled today: saves a query per elder per minute. The
 *  truth is claimOnce; losing this set on restart is harmless. */
const settledToday = new Set<string>();
let settledDate = "";

const SILENCE_SWEEP_EVERY_MS = 15 * 60_000;
let lastSilenceSweepAt = 0;

async function tick(): Promise<void> {
  const now = new Date();
  const since = new Date(Math.max(lastTickAt?.getTime() ?? 0, now.getTime() - DOSE_CATCH_UP_MS));
  const { date, hhmm } = localParts(now);
  if (settledDate !== date) {
    settledToday.clear();
    settledDate = date;
  }
  // Independentes: um erro num nao pode calar os outros, nem ficar invisivel.
  // `lastTickAt` so avanca se os remedios foram processados: numa queda do banco
  // a proxima volta refaz os minutos perdidos (claimOnce impede repeticao).
  try {
    await tickMedications(localMinutesBetween(since, now));
    lastTickAt = now;
  } catch (err) {
    console.error("[elder] lembretes de remedio falharam:", err instanceof Error ? err.message : err);
  }
  try {
    await tickCheckIns(hhmm, date);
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
