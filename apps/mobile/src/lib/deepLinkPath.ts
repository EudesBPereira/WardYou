/** In-app path of a WardYou link, or null when the link is not ours. Pure. */
export function deepLinkPath(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /^(?:wardyou:\/{2,3}|https:\/\/app\.wardyou\.com\/)([^#]*)/i.exec(url);
  const path = m?.[1]?.replace(/^\/+/, "");
  // Bare "wardyou://" (or "?query" alone) just opens the app.
  return path && !path.startsWith("?") ? `/${path}` : null;
}
