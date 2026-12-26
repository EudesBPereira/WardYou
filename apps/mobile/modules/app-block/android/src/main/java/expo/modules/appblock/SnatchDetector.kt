package expo.modules.appblock

import java.util.Locale

/**
 * Decides whether a movement is a SNATCH, from accelerometer magnitude alone.
 * Pure Kotlin on purpose (no Android types): covered by SnatchDetectorTest.
 * iOS uses a TypeScript twin (src/features/sos/snatchDetector.ts): change both.
 *
 * Why it exists (founder, 2026-12-26): dropping the phone on the sofa fired the
 * siren. The old rule was "3 readings >= 2.8G within 500 ms", and an impact that
 * bounces passes it. The height of the peak does not tell a drop from a theft;
 * what happens AFTER does:
 *
 *   drop:    (free fall) -> impact -> the phone comes to REST
 *   snatch:  pull -> the phone KEEPS moving hard (someone running or riding off)
 *
 * So a hard pull is only a SUSPICION. It becomes an alarm if strong movement
 * goes on for the following seconds:
 *  1. suspicion: 3 peaks >= threshold, at least 50 ms apart, within 500 ms
 *     (spacing matters: when another app speeds the sensor up, one single bump
 *     yields several readings);
 *  2. ignored if the phone was ALREADY moving hard before it (running,
 *     jumping): a snatch breaks a calm state;
 *  3. 500 ms for the impact to die out, then 5 slots of 500 ms are watched.
 *     Two still slots at the start end it early. 4 of 5 active slots = alarm;
 *  4. after a free fall the bar is higher (5 of 5, twice the movement).
 *
 * Cost: the alarm comes 2.5 to 3 s after the pull. Known limits: a snatch from
 * someone already running is not detected; starting to run suddenly can still
 * look like one (the 5 s "false alarm" window remains for that).
 *
 * Times are SAMPLE times (ms, any origin), so batched delivery works the same.
 */
internal class SnatchDetector(private val thresholdG: Float = DEFAULT_THRESHOLD_G) {
  companion object {
    const val DEFAULT_THRESHOLD_G = 2.8f
    const val CONFIRM_PEAKS = 3
    const val PEAK_SPACING_MS = 50L
    const val CONFIRM_WINDOW_MS = 500L
    const val SLOT_MS = 500L
    const val SETTLE_MS = 500L
    const val WATCH_SLOTS = 5
    const val MIN_ACTIVE_SLOTS = 4
    /** Peak-to-peak swing (G) of a slot. Resting ~0.02; running well above 1. */
    const val STILL_G = 0.15f
    const val ACTIVE_G = 0.4f
    const val ACTIVE_AFTER_FALL_G = 0.8f
    const val FREE_FALL_G = 0.4f
    const val FREE_FALL_LOOKBACK_MS = 1_000L
    const val VIGOROUS_BEFORE_G = 1.2f
    const val BEFORE_SLOTS = 8
    const val BEFORE_GAP_MS = 600L
    private const val MAX_GAP_MS = 2_000L
    private const val MAX_SAMPLES = 2_048
    private const val HISTORY_MS =
      SETTLE_MS + (WATCH_SLOTS + BEFORE_SLOTS + 1) * SLOT_MS + BEFORE_GAP_MS + CONFIRM_WINDOW_MS
  }

  enum class Verdict { SUSPECT, DISCARDED, SNATCH }
  /** [detail] carries only magnitudes and counts: safe to log. */
  class Result(val verdict: Verdict, val detail: String)

  private class Sample(val t: Long, val g: Float)

  private val samples = ArrayDeque<Sample>()
  private val peaks = ArrayDeque<Long>()
  private var suspectAt = -1L
  private var fellBefore = false

  /** Feed one reading. Non-null only when something was decided on it. */
  fun onSample(tMs: Long, g: Float): Result? {
    val last = samples.lastOrNull()
    if (last != null && (tMs < last.t || tMs - last.t > MAX_GAP_MS)) reset()
    samples.addLast(Sample(tMs, g))
    while (samples.size > MAX_SAMPLES || samples.first().t < tMs - HISTORY_MS) samples.removeFirst()
    return if (suspectAt >= 0) watch(tMs) else lookForPull(tMs, g)
  }

  fun reset() {
    samples.clear()
    peaks.clear()
    suspectAt = -1L
    fellBefore = false
  }

  private fun lookForPull(t: Long, g: Float): Result? {
    if (g < thresholdG) return null
    while (peaks.isNotEmpty() && t - peaks.first() > CONFIRM_WINDOW_MS) peaks.removeFirst()
    if (peaks.isNotEmpty() && t - peaks.last() < PEAK_SPACING_MS) return null
    peaks.addLast(t)
    if (peaks.size < CONFIRM_PEAKS) return null

    val first = peaks.first()
    peaks.clear()
    val before = (1..BEFORE_SLOTS).mapNotNull { swing(first - BEFORE_GAP_MS - it * SLOT_MS) }
    val vigorous = before.count { it >= VIGOROUS_BEFORE_G }
    if (before.size >= BEFORE_SLOTS / 2 && vigorous * 4 >= before.size * 3) {
      return Result(Verdict.DISCARDED, "movimento forte ja vinha de antes ($vigorous/${before.size})")
    }
    fellBefore = hadFreeFall(first)
    suspectAt = t
    return Result(Verdict.SUSPECT, "pico=${fmt(g)}G queda=$fellBefore antes=$vigorous/${before.size}")
  }

  private fun watch(t: Long): Result? {
    val from = suspectAt + SETTLE_MS
    val done = ((t - from) / SLOT_MS).toInt().coerceIn(0, WATCH_SLOTS)
    if (t < from || done == 0) return null
    val swings = (0 until done).map { swing(from + it * SLOT_MS) ?: 0f }
    val needG = if (fellBefore) ACTIVE_AFTER_FALL_G else ACTIVE_G
    val needSlots = if (fellBefore) WATCH_SLOTS else MIN_ACTIVE_SLOTS
    val active = swings.count { it >= needG }
    val detail = "depois=" + swings.joinToString("/") { fmt(it) } + "G queda=$fellBefore"
    val stopped = done >= 2 && swings[0] < STILL_G && swings[1] < STILL_G
    // Decide as soon as the outcome can no longer change, either way.
    val hopeless = active + (WATCH_SLOTS - done) < needSlots
    val snatch = !stopped && active >= needSlots
    if (!stopped && !hopeless && !snatch) return null
    suspectAt = -1L
    fellBefore = false
    return Result(if (snatch) Verdict.SNATCH else Verdict.DISCARDED, detail)
  }

  /** Peak-to-peak magnitude in [start, start + SLOT_MS); null without data. */
  private fun swing(start: Long): Float? {
    var min = Float.MAX_VALUE
    var max = -Float.MAX_VALUE
    var n = 0
    for (s in samples) {
      if (s.t < start) continue
      if (s.t >= start + SLOT_MS) break
      if (s.g < min) min = s.g
      if (s.g > max) max = s.g
      n++
    }
    return if (n < 2) null else max - min
  }

  /** Two near-weightless readings >= 50 ms apart, in a row, before [first]. */
  private fun hadFreeFall(first: Long): Boolean {
    var since = -1L
    for (s in samples) {
      if (s.t < first - FREE_FALL_LOOKBACK_MS) continue
      if (s.t >= first) break
      if (s.g < FREE_FALL_G) {
        if (since < 0) since = s.t
        if (s.t - since >= PEAK_SPACING_MS) return true
      } else since = -1L
    }
    return false
  }

  private fun fmt(v: Float) = String.format(Locale.US, "%.2f", v)
}
