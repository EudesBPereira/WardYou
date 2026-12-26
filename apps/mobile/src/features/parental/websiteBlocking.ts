// Pure host/domain matching for the parental "blocked websites" feature — zero
// React Native / native-module imports, so it runs under a plain Node test
// runner (see websiteBlocking.test.ts), same pattern as enforcementLogic.ts.
//
// This is the SPEC, not the enforcer: the actual blocking decision happens
// on-device, natively, in Kotlin (AppBlockWebsiteRules.kt,
// apps/mobile/modules/app-block/android/src/main/java/expo/modules/appblock/),
// because it has to run off the browser's address-bar text read via
// AccessibilityService — there is no ~60s JS sync loop involved here, unlike
// app-level enforcement. AppBlockWebsiteRules.kt deliberately mirrors the two
// functions below line-for-line; if you change the matching rule here, change
// it there too (and vice versa) or the two enforcement paths silently diverge.

/**
 * Pulls a bare host out of whatever text a browser's address bar is showing —
 * a full URL, just a host, or a typed search query — or `null` when there's
 * nothing URL-shaped to check (a plain search query with no dot, an empty or
 * placeholder bar like "Pesquisar ou digitar URL").
 */
export function extractHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let h = raw.trim().toLowerCase();
  if (!h || /\s/.test(h)) return null; // "melhores memes 2026" — a search, not a URL
  h = h.replace(/^[a-z][a-z0-9+.-]*:\/\//, ""); // strip scheme
  // Path/query/fragment FIRST, userinfo after. The old order (userinfo first)
  // read "medium.com/@alguem" or "site.com/busca?e=a@b" as userinfo, threw away
  // everything before the "@", and returned a dotless leftover -> null -> the
  // blocked site sailed through. Userinfo only exists in the authority part.
  const cut = h.search(/[/?#]/);
  if (cut >= 0) h = h.slice(0, cut); // strip path/query/fragment
  const at = h.lastIndexOf("@");
  if (at >= 0) h = h.slice(at + 1); // strip userinfo (user:pass@host)
  const colon = h.lastIndexOf(":");
  if (colon > 0 && /^\d+$/.test(h.slice(colon + 1))) h = h.slice(0, colon); // strip :port
  h = h.replace(/\.+$/, ""); // "example.com." (FQDN root dot)
  if (!h || !h.includes(".")) return null; // no TLD-shaped tail — not a real host
  return h;
}

/**
 * True if `host` is `domain` itself or any subdomain of it. "g1.com.br"
 * matches "www.g1.com.br" and "m.g1.com.br" (subdomains), but never
 * "naog1.com.br" (a different registrable domain that merely contains the
 * string) — the whole point of comparing on a `.`-boundary suffix instead of
 * a raw substring/`includes()` check.
 */
export function isHostBlocked(host: string, blockedDomains: string[]): boolean {
  const h = host.trim().toLowerCase().replace(/^www\./, "");
  if (!h) return false;
  for (const raw of blockedDomains) {
    // A stored entry that is a full URL ("https://www.g1.com.br/") is reduced
    // to its host first; a bare domain passes through extractHost unchanged.
    const d = (extractHost(raw) ?? raw.trim().toLowerCase()).replace(/^www\./, "");
    if (!d) continue;
    if (h === d || h.endsWith(`.${d}`)) return true;
  }
  return false;
}

// --- "Bloquear conteudo adulto" (one switch, ~950k domains) ------------------
//
// The list ships inside the APK as a compact asset
// (modules/app-block/android/src/main/assets/wardyou_adult_domains.bin, built
// by scripts/build-adult-list.mjs FROM THIS FILE's adultHostHash): one 40-bit
// fingerprint per domain, sorted, delta+varint encoded (~3 MB instead of 18 MB
// of text). The device binary-searches the fingerprints of the visited host and
// its parent domains. 40 bits over ~950k entries -> ~1e-6 false-positive
// chance per lookup. AppBlockAdultFilter.kt mirrors these functions.

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

/** FNV-1a 64 over the UTF-8 bytes, top 40 bits (as a JS number: < 2^53). */
export function adultHostHash(host: string): number {
  let h = FNV_OFFSET;
  for (const b of new TextEncoder().encode(host)) {
    h ^= BigInt(b);
    h = (h * FNV_PRIME) & MASK64;
  }
  return Number(h >> 24n);
}

/** The list's own normalization: lowercase, no "www.", must have a dot. */
export function normalizeListDomain(raw: string): string | null {
  const d = raw.trim().toLowerCase().replace(/^www\./, "").replace(/\.+$/, "");
  if (!d || d.startsWith("#") || !d.includes(".") || /\s/.test(d)) return null;
  return d;
}

/**
 * Host and every parent domain with at least two labels: "m.site.com.br" ->
 * ["m.site.com.br", "site.com.br", "com.br"]. A listed "site.com" therefore
 * covers its subdomains. ("com.br"/"co.uk" are looked up too; no public suffix
 * is in an adult list, and a lookup is a ~20-step binary search.)
 */
export function hostLookupKeys(host: string): string[] {
  const h = normalizeListDomain(host);
  if (!h) return [];
  const labels = h.split(".");
  const out: string[] = [];
  for (let i = 0; i <= labels.length - 2; i++) out.push(labels.slice(i).join("."));
  return out;
}

// Host fragments that are unambiguous on their own (no "sex": it is inside
// "essex", "sussex", "middlesex"...).
const ADULT_HOST_WORDS = ["porn", "xxx", "hentai", "xvideos", "xnxx"];

/** Keyword safety net for hosts the list does not know yet. */
export function hostHasAdultKeyword(host: string): boolean {
  const h = host.toLowerCase();
  return ADULT_HOST_WORDS.some((w) => h.includes(w));
}

// Whole search words that mean "explicit" in pt/en/es/fr (matched per word,
// after removing accents). "sexo"/"sex" are deliberately absent: a child
// researching "sexo dos animais" for school must not be blocked.
const ADULT_SEARCH_PREFIXES = ["porn", "hentai", "xvideo", "xnxx", "pornhub", "onlyfans", "camgirl"];
const ADULT_SEARCH_WORDS = new Set([
  "xxx", "nudes", "nsfw", "milf", "rule34",
  "putaria", "safadas", "safada",
  "follando", "tetonas", "culonas",
]);
// Other alphabets, matched anywhere: they have no a-z words (and some no spaces).
// Only terms with no innocent use inside another word.
const ADULT_SEARCH_OTHER_SCRIPTS = ["порно", "хентай", "ポルノ", "エロ動画", "色情", "포르노", "야동", "إباحي", "πορνο", "פורנו", "पोर्न"];

/** "%d0%bf..." -> text; a malformed escape leaves the text as it was. */
function decodeQuery(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * True when what the address bar shows is a SEARCH for explicit content:
 * either typed words ("videos porno") or a search URL whose query carries them
 * ("google.com/search?q=porno"). Lets the filter catch the results page, where
 * the host is just google.com.
 */
export function isAdultSearch(rawBarText: string | null | undefined): boolean {
  if (!rawBarText) return false;
  const decoded = decodeQuery(rawBarText.toLowerCase());
  if (ADULT_SEARCH_OTHER_SCRIPTS.some((w) => decoded.includes(w))) return true;
  let text = rawBarText.toLowerCase();
  const q = text.indexOf("?");
  if (q >= 0 && /^([a-z][a-z0-9+.-]*:\/\/)?[^\s/?#]+\.[^\s/?#]+/.test(text)) {
    // URL: only its query string counts (the path of a normal site is not a search).
    text = text.slice(q + 1).replace(/%[0-9a-f]{2}/g, " ").replace(/[&=+_]/g, " ");
  } else if (!/\s/.test(text.trim())) {
    // A single token that is a host/URL without query: the host check covers it.
    if (text.includes(".")) return false;
  }
  const words = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return words.some((w) => ADULT_SEARCH_WORDS.has(w) || ADULT_SEARCH_PREFIXES.some((p) => w.startsWith(p)));
}
