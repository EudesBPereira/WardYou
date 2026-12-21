package expo.modules.appblock

import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.PowerManager
import android.util.Log
import org.json.JSONObject
import java.util.Calendar

/**
 * Screen time measured and enforced NATIVELY (2026-12-21).
 *
 * Until then every usage-based rule (daily limit, per-app limit, entertainment
 * limit) was decided in JS with UsageStatsManager.queryUsageStats, and on the
 * Redmi a child could stay in YouTube forever with a 1 min limit, for two reasons:
 *  1. queryUsageStats does not include the session still OPEN (it read 00:00
 *     after 3 minutes in YouTube);
 *  2. the JS loop that compared it with the limit only ticks while WardYou itself
 *     is on screen - and the child was in YouTube.
 *
 * Here usage comes from the event log (open session included) and
 * AppBlockAccessibilityService re-reads it every USAGE_TICK_MS, so a limit fires
 * in the middle of a video and rolls over at midnight with WardYou closed.
 */
object AppBlockUsage {
  private const val LOG_TAG = "wardyou-usage"

  /** How far before midnight to look for the app that was already open. */
  private const val LOOKBACK_MS = 6 * 60 * 60 * 1000L

  /** Minutes per countable package on `day`, and what is on screen now. */
  class Snapshot(val day: String, val minutes: Map<String, Int>, val foreground: String?) {
    val total: Int = minutes.values.sum()
  }

  @Volatile
  private var snapshot: Snapshot? = null

  fun dayKey(millis: Long = System.currentTimeMillis()): String {
    val c = Calendar.getInstance().apply { timeInMillis = millis }
    return String.format(
      java.util.Locale.US, "%04d-%02d-%02d",
      c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH),
    )
  }

  /** Local midnight `daysAgo` days back (Calendar handles DST days). */
  private fun dayStart(daysAgo: Int): Long = Calendar.getInstance().apply {
    set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    add(Calendar.DAY_OF_YEAR, -daysAgo)
  }.timeInMillis

  /**
   * Foreground time per package between two instants, or null when it could not
   * be measured (no permission, OEM quirk) - which must never read as "zero".
   * One app is in front at a time; it stops counting on its own PAUSED/STOPPED,
   * when another app resumes, or when the screen goes off. The class name matters:
   * inside one app, screen A's STOPPED arrives after screen B's RESUMED.
   */
  private fun foregroundTime(context: Context, from: Long, to: Long): Pair<Map<String, Long>, String?>? {
    if (!AppBlockControls.hasUsageAccess(context)) return null
    val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return null
    val events = try {
      usm.queryEvents(from - LOOKBACK_MS, to)
    } catch (e: Exception) {
      Log.w(LOG_TAG, "queryEvents falhou: " + e.javaClass.simpleName)
      return null
    } ?: return null
    val totals = HashMap<String, Long>()
    var pkg: String? = null
    var cls: String? = null
    var since = 0L
    var seen = 0
    fun close(at: Long) {
      val p = pkg ?: return
      val ms = minOf(at, to) - maxOf(since, from)
      if (ms > 0) totals[p] = (totals[p] ?: 0L) + ms
      pkg = null
      cls = null
    }
    val e = UsageEvents.Event()
    while (events.hasNextEvent()) {
      events.getNextEvent(e)
      seen++
      when (e.eventType) {
        1 -> { // ACTIVITY_RESUMED (MOVE_TO_FOREGROUND before API 29)
          close(e.timeStamp)
          pkg = e.packageName
          cls = e.className
          since = e.timeStamp
        }
        2, 23 -> if (e.packageName == pkg && e.className == cls) close(e.timeStamp) // PAUSED / STOPPED
        16, 26 -> close(e.timeStamp) // SCREEN_NON_INTERACTIVE / DEVICE_SHUTDOWN
        27 -> { pkg = null; cls = null } // DEVICE_STARTUP without a shutdown event: end unknown, count nothing
      }
    }
    if (seen == 0) return null
    val live = System.currentTimeMillis() - to < 5_000L
    val interactive = (context.getSystemService(Context.POWER_SERVICE) as? PowerManager)?.isInteractive ?: true
    val front = if (live && interactive) pkg else null
    if (!live || interactive) close(to)
    return Pair(totals, front)
  }

  /** Whole minutes per package on a local day (0 = today), launcher / WardYou /
   *  Settings / keyboards excluded. Null = could not measure. */
  fun minutesOn(context: Context, daysAgo: Int): Map<String, Int>? {
    val from = dayStart(daysAgo)
    val to = if (daysAgo == 0) System.currentTimeMillis() else dayStart(daysAgo - 1)
    val (totals, _) = foregroundTime(context, from, to) ?: return null
    return countable(context, totals)
  }

  private fun countable(context: Context, totals: Map<String, Long>): Map<String, Int> {
    val skip = AppBlockCategories.uncountedPackages(context)
    val out = HashMap<String, Int>()
    for ((p, ms) in totals) {
      val min = (ms / 60_000L).toInt()
      if (min > 0 && !skip.contains(p)) out[p] = min
    }
    return out
  }

  /** Re-reads today's usage. Call off the main thread (walks the day's events). */
  fun refresh(context: Context): Snapshot? {
    val now = System.currentTimeMillis()
    val (totals, front) = foregroundTime(context, dayStart(0), now) ?: return null
    return Snapshot(dayKey(now), countable(context, totals), front).also { snapshot = it }
  }

  /**
   * Is this package out of time right now? Reads the last snapshot and the limits
   * shipped by enforcement.ts:
   * `{"day":"2026-12-21","total":295,"base":240,"exhausted":false,"apps":{"com.x":30},"ent":60}`
   *  - total: daily limit + extra time granted on `day`; on any other day only
   *    `base` holds (yesterday's extra does not carry over);
   *  - exhausted: the server says the day is over (it also sums other phones).
   * No limits / no measurement = false: never lock a phone out on missing data.
   */
  fun isOutOfTime(context: Context, pkg: String): Boolean = outOfTimeBy(context, pkg) != null

  /**
   * Which limit ran out: "day", "ent" (entertainment) or "app"; null = none.
   * Extra time granted today lifts the day AND the entertainment limit: the
   * guardian who approves "+30 min" from the YouTube panel expects YouTube to
   * open. A per-app limit is only lifted by allowing that app for a while.
   */
  fun outOfTimeBy(context: Context, pkg: String): String? {
    return try {
      val raw = AppBlockPrefs.usageLimits(context)
      if (raw.length < 3) return null
      val limits = JSONObject(raw)
      val today = dayKey()
      val sameDay = limits.optString("day") == today
      if (sameDay && limits.optBoolean("exhausted")) return "day"
      val snap = snapshot?.takeIf { it.day == today } ?: return null
      val base = limits.optInt("base", -1)
      val total = if (sameDay) limits.optInt("total", -1) else base
      if (total >= 0 && snap.total >= total) return "day"
      val own = limits.optJSONObject("apps")?.optInt(pkg, -1) ?: -1
      if (own >= 0 && (snap.minutes[pkg] ?: 0) >= own) return "app"
      val ent = limits.optInt("ent", -1)
      if (ent >= 0) {
        val cats = JSONObject(AppBlockPrefs.packageCategories(context)) // entertainment apps only
        val extra = if (total > base && base >= 0) total - base else 0
        if (cats.has(pkg) && snap.minutes.entries.sumOf { if (cats.has(it.key)) it.value else 0 } >= ent + extra) return "ent"
      }
      null
    } catch (e: Exception) {
      Log.w(LOG_TAG, "limites ignorados: " + e.javaClass.simpleName)
      null
    }
  }
}
