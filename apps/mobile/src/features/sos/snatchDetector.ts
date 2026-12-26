/**
 * Snatch or just a bump? TypeScript twin of SnatchDetector.kt (Android), used by
 * the iOS fallback. Same rules and numbers: a change in one goes in the other.
 *
 * A drop ends with the phone at REST; a snatch KEEPS moving hard. So a hard pull
 * (3 peaks within 500 ms) is only a suspicion, confirmed or discarded by the next
 * 2.5 to 3 s. The full reasoning and the known limits are in the Kotlin file.
 */
export type SnatchVerdict = "suspect" | "discarded" | "snatch";

const THRESHOLD_G = 2.8;
const CONFIRM_PEAKS = 3;
const PEAK_SPACING_MS = 50;
const CONFIRM_WINDOW_MS = 500;
const SLOT_MS = 500;
const SETTLE_MS = 500;
const WATCH_SLOTS = 5;
const MIN_ACTIVE_SLOTS = 4;
/** Peak-to-peak swing (G) of a slot. Resting ~0.02; running well above 1. */
const STILL_G = 0.15;
const ACTIVE_G = 0.4;
const ACTIVE_AFTER_FALL_G = 0.8;
const FREE_FALL_G = 0.4;
const FREE_FALL_LOOKBACK_MS = 1_000;
const VIGOROUS_BEFORE_G = 1.2;
const BEFORE_SLOTS = 8;
const BEFORE_GAP_MS = 600;
const MAX_GAP_MS = 2_000;
const MAX_SAMPLES = 2_048;
const HISTORY_MS =
  SETTLE_MS + (WATCH_SLOTS + BEFORE_SLOTS + 1) * SLOT_MS + BEFORE_GAP_MS + CONFIRM_WINDOW_MS;

type Sample = { t: number; g: number };

/** Feed it every reading (time in ms, magnitude in G); non-null when it decided something. */
export function createSnatchDetector(): (t: number, g: number) => SnatchVerdict | null {
  let samples: Sample[] = [];
  let peaks: number[] = [];
  let suspectAt: number | null = null;
  let fellBefore = false;

  /** Peak-to-peak magnitude in [start, start + SLOT_MS); null without data. */
  const swing = (start: number): number | null => {
    const slot = samples.filter((s) => s.t >= start && s.t < start + SLOT_MS).map((s) => s.g);
    return slot.length < 2 ? null : Math.max(...slot) - Math.min(...slot);
  };

  /** Near-weightless for at least 50 ms in a row shortly before the first peak. */
  const hadFreeFall = (first: number): boolean => {
    let since: number | null = null;
    for (const s of samples) {
      if (s.t < first - FREE_FALL_LOOKBACK_MS) continue;
      if (s.t >= first) break;
      if (s.g >= FREE_FALL_G) {
        since = null;
        continue;
      }
      since ??= s.t;
      if (s.t - since >= PEAK_SPACING_MS) return true;
    }
    return false;
  };

  const lookForPull = (t: number, g: number): SnatchVerdict | null => {
    if (g < THRESHOLD_G) return null;
    peaks = peaks.filter((p) => t - p <= CONFIRM_WINDOW_MS);
    const lastPeak = peaks.at(-1);
    if (lastPeak !== undefined && t - lastPeak < PEAK_SPACING_MS) return null;
    peaks.push(t);
    if (peaks.length < CONFIRM_PEAKS) return null;

    const first = peaks[0]!;
    peaks = [];
    const before: number[] = [];
    for (let i = 1; i <= BEFORE_SLOTS; i++) {
      const s = swing(first - BEFORE_GAP_MS - i * SLOT_MS);
      if (s !== null) before.push(s);
    }
    const vigorous = before.filter((s) => s >= VIGOROUS_BEFORE_G).length;
    // Already running or jumping: a snatch breaks a calm state.
    if (before.length >= BEFORE_SLOTS / 2 && vigorous * 4 >= before.length * 3) return "discarded";
    fellBefore = hadFreeFall(first);
    suspectAt = t;
    return "suspect";
  };

  const watch = (t: number, since: number): SnatchVerdict | null => {
    const from = since + SETTLE_MS;
    const done = Math.min(WATCH_SLOTS, Math.floor((t - from) / SLOT_MS));
    if (done < 1) return null;
    const swings = Array.from({ length: done }, (_, i) => swing(from + i * SLOT_MS) ?? 0);
    const needG = fellBefore ? ACTIVE_AFTER_FALL_G : ACTIVE_G;
    const needSlots = fellBefore ? WATCH_SLOTS : MIN_ACTIVE_SLOTS;
    const active = swings.filter((s) => s >= needG).length;
    const stopped = done >= 2 && swings[0]! < STILL_G && swings[1]! < STILL_G;
    // Decide as soon as the outcome can no longer change, either way.
    const hopeless = active + (WATCH_SLOTS - done) < needSlots;
    const snatch = !stopped && active >= needSlots;
    if (!stopped && !hopeless && !snatch) return null;
    suspectAt = null;
    fellBefore = false;
    return snatch ? "snatch" : "discarded";
  };

  return (t, g) => {
    const last = samples.at(-1);
    if (last && (t < last.t || t - last.t > MAX_GAP_MS)) {
      samples = [];
      peaks = [];
      suspectAt = null;
      fellBefore = false;
    }
    samples.push({ t, g });
    const oldest = t - HISTORY_MS;
    while (samples.length > MAX_SAMPLES || samples[0]!.t < oldest) samples.shift();
    return suspectAt === null ? lookForPull(t, g) : watch(t, suspectAt);
  };
}
