import { PUSH_LANGS, type PushLang } from "./pushMessages.js";

const known = (raw: unknown): PushLang | null => {
  if (typeof raw !== "string") return null;
  const two = raw.trim().slice(0, 2).toLowerCase();
  return (PUSH_LANGS as readonly string[]).includes(two) ? (two as PushLang) : null;
};

/**
 * Language of a page or e-mail the server itself writes: the explicit choice
 * (`?lang=` / the app's language) wins, then the browser's `Accept-Language` in
 * order of preference, then English. No country is the default.
 */
export function pickLanguage(explicit: unknown, acceptLanguage?: string): PushLang {
  const chosen = known(explicit);
  if (chosen) return chosen;
  const ranked = (acceptLanguage ?? "")
    .split(",")
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const weight = q ? Number(q.slice(2)) : 1;
      return { tag, weight: Number.isFinite(weight) ? weight : 0, i };
    })
    .filter((r) => r.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.i - b.i);
  for (const r of ranked) {
    const lang = known(r.tag);
    if (lang) return lang;
  }
  return "en";
}
