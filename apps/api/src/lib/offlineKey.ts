import { createHmac } from "node:crypto";

/**
 * Per-child key for the offline release code (see apps/mobile
 * src/features/parental/offlineCode.ts). Derived, not stored: the schema is
 * owned by the legacy database and this needs no table. The same child always
 * gets the same key, so every guardian phone and the child's phone agree
 * without talking to each other. Rotating the secret rotates every key; phones
 * pick the new one up on their next online sync.
 */
export function offlineKeyFor(secret: string, childUserId: string): string {
  return createHmac("sha256", secret).update(`wardyou-offline-key:v1:${childUserId.toLowerCase()}`).digest("hex");
}

export const OFFLINE_RELEASE_MINUTES = [15, 30, 60, 120] as const;
