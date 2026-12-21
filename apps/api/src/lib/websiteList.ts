// The child's blocked-website list lives in ONE text column
// (child_device_policies.BlockedWebsites, comma-separated). The schema is
// owned by the legacy database (no migrations from this repo), so the
// "bloquear conteudo adulto" switch rides in that same column as a sentinel
// token -- same trick as the `__wardyou.*` sentinels in app_rules. It can never
// collide with a real entry: normalizeDomain() only accepts [a-z0-9-] labels,
// so nothing a guardian types can produce "__wardyou.adult".
//
// The API never hands the token out as a "domain": callers get
// `{ domains, blockAdultContent }`.

export const ADULT_CONTENT_SENTINEL = "__wardyou.adult";

export interface WebsiteList {
  domains: string[];
  blockAdultContent: boolean;
}

export function parseBlockedWebsites(raw: string | null | undefined): WebsiteList {
  const entries = (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return {
    domains: entries.filter((e) => e !== ADULT_CONTENT_SENTINEL),
    blockAdultContent: entries.includes(ADULT_CONTENT_SENTINEL),
  };
}

/** Column value, or null when there is nothing to store. */
export function serializeBlockedWebsites(list: WebsiteList): string | null {
  const entries = list.domains.filter((d) => d && d !== ADULT_CONTENT_SENTINEL);
  if (list.blockAdultContent) entries.unshift(ADULT_CONTENT_SENTINEL);
  return entries.length === 0 ? null : entries.join(",");
}
