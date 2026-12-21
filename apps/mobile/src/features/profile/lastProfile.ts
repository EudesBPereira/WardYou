import type { QueryClient } from "@tanstack/react-query";
import { storage } from "@/lib/storage";
import { useSession } from "@/stores/session";
import type { ProfileDto } from "./queries";

/**
 * The last profile the server gave this account, kept on the phone.
 *
 * The profile picks the whole shell (child, elder, guardian) and the app lock
 * waits for it, so opening the app with no internet stopped on a blank screen
 * forever: no SOS, no emergency numbers. Seen on 2026-12-21 in airplane mode.
 * It only opens the app; every request still goes through the server's rules.
 */
export const LAST_PROFILE_KEY = "wardyou_last_profile";

let lastSaved: string | null = null;

export async function rememberProfile(profile: ProfileDto): Promise<void> {
  try {
    // Opening on an old "pending" would flash "awaiting approval" at someone
    // already approved. "onboarding" is kept: that is what a solo traveler is.
    if (profile.appProfile === "pending" || profile.termsAccepted === false) {
      lastSaved = null;
      await storage.removeItem(LAST_PROFILE_KEY);
      return;
    }
    // The photo can be a whole image in base64; the session already has it.
    const value = JSON.stringify({ ...profile, avatarUrl: null });
    if (value === lastSaved) return;
    await storage.setItem(LAST_PROFILE_KEY, value);
    lastSaved = value;
  } catch {
    /* best-effort */
  }
}

/** Puts the saved profile on screen until the server answers. */
export async function restoreLastProfile(queryClient: QueryClient): Promise<void> {
  try {
    const raw = await storage.getItem(LAST_PROFILE_KEY);
    if (!raw) return;
    const profile = JSON.parse(raw) as ProfileDto;
    const session = useSession.getState().session;
    if (!session || profile.userId !== session.userId) return;
    if (queryClient.getQueryData(["profile", "me"])) return; // the server was faster
    // updatedAt in the past: stale from birth, so it is always refetched.
    queryClient.setQueryData(["profile", "me"], { ...profile, avatarUrl: session.avatarUrl ?? null }, { updatedAt: 1 });
  } catch {
    /* no saved profile: same as before */
  }
}
