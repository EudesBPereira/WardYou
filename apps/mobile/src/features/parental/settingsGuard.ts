// Pure classifier for the "guarda das Configuracoes" (anti-tamper) feature --
// zero React Native / native imports, so it runs under a plain Node test
// runner (settingsGuard.test.ts), same pattern as websiteBlocking.ts.
//
// This is the SPEC, not the enforcer: the real decision happens on-device in
// Kotlin (AppBlockSettingsGuard.kt, apps/mobile/modules/app-block/android/...),
// off the visible text of a Settings window read via AccessibilityService.
// The Kotlin object mirrors this file LINE FOR LINE -- change one, change the
// other, or the two silently diverge.
//
// WHY: `am force-stop com.wardyou.app` (or Configuracoes -> Apps -> WardYou ->
// "Forcar parada") makes Android REMOVE the accessibility service from
// enabled_accessibility_services (proven on a Redmi Note 10, 2026-12-20). With
// the service gone every block disappears. The reference parental apps
// (Kids360, Qustodio, Family Link) therefore refuse the screens that can turn
// protection off. We do the same, but ONLY for those screens: a false positive
// here locks the child out of Settings (Wi-Fi, battery...), so each rule below
// needs the app NAME *and* a signal specific to the dangerous screen.

export type GuardScreen = "app-info" | "accessibility" | "device-admin" | "uninstall";

/** "settings" = Configuracoes / MIUI Seguranca; "installer" = the package
 *  installer's uninstall prompt (a different package, a different window). */
export type GuardKind = "settings" | "installer";

/** Localized strings (raw, as the device shows them) that only exist on one
 *  specific screen. Kotlin reads them from the app's own resources. */
export interface GuardMarkers {
  /** android:description of the accessibility service -- only on its detail page. */
  serviceDescription: string[];
  /** Device-admin description + disable warning -- only on the admin page. */
  adminTexts: string[];
}

/** Lowercase, no diacritics, apostrophes -> space, single-spaced. */
export function normalizeScreenText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[‘’'`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** First 32 normalized chars: enough to be unique, short enough to survive a
 *  Settings page that wraps or truncates the description. */
export function markerSnippet(s: string): string {
  return normalizeScreenText(s).slice(0, 32);
}

// App-info buttons. Matched by EQUALITY (after trimming trailing punctuation),
// never "contains": "Desativar notificacoes" on the notification page of the
// app must not count as the "Desativar" button.
const DANGER_BUTTONS = [
  // force stop
  "forcar parada",
  "force stop",
  "forzar detencion",
  "forcer l arret",
  // uninstall
  "desinstalar",
  "uninstall",
  "desinstaller",
  // disable
  "desativar",
  "desabilitar",
  "disable",
  "desactivar",
  "deshabilitar",
  "desactiver",
  // clear data
  "limpar dados",
  "limpar armazenamento",
  "clear data",
  "clear storage",
  "borrar datos",
  "borrar almacenamiento",
  "effacer les donnees",
  "supprimer les donnees",
  "vider l espace de stockage",
];

// "Deactivate this device admin app" and friends (prefix + word boundary).
const DEACTIVATE_PREFIXES = ["desativar", "deactivate", "desactivar", "desactiver"];

// "Use <service>" toggle title on the accessibility detail page, and the
// "Stop <service>?" confirmation dialog.
const USE_PREFIXES = ["usar ", "use ", "utilizar ", "utiliser "];
const STOP_PREFIXES = ["parar ", "stop ", "detener ", "arreter "];

// Substrings of the package installer's uninstall prompt.
const UNINSTALL_WORDS = ["desinstal", "uninstall"];

function stripTail(t: string): string {
  return t.replace(/[\s.?!…:]+$/u, "");
}

function startsWithWord(t: string, prefix: string): boolean {
  if (!t.startsWith(prefix)) return false;
  if (t.length === prefix.length) return true;
  return !/\p{L}/u.test(t[prefix.length]!);
}

/**
 * Which "turn protection off" screen are these window texts, or null when it
 * is anything else (the whole rest of Settings must stay usable).
 *
 * `rawTexts` = text + contentDescription of every node of the active window.
 */
export function classifyGuardScreen(
  rawTexts: string[],
  kind: GuardKind,
  markers: GuardMarkers,
): GuardScreen | null {
  const texts = rawTexts.map(normalizeScreenText).filter((t) => t.length > 0);
  // Gate: no mention of the app at all -> not about us. (Kotlin runs this gate
  // first through findAccessibilityNodeInfosByText: one IPC, no tree walk.)
  if (!texts.some((t) => t.includes("wardyou"))) return null;

  if (kind === "installer") {
    return texts.some((t) => UNINSTALL_WORDS.some((w) => t.includes(w))) ? "uninstall" : null;
  }

  const has = (snips: string[]) => snips.some((s) => s.length > 0 && texts.some((t) => t.includes(s)));

  // Device admin page. Only the DEACTIVATE variant is guarded: the activate
  // variant (onboarding, "Ativar este app de administracao") must keep working.
  if (has(markers.adminTexts.map(markerSnippet))) {
    return texts.some((t) => DEACTIVATE_PREFIXES.some((p) => startsWithWord(t, p))) ? "device-admin" : null;
  }

  // Accessibility detail page of OUR service (the list of services does not
  // carry the description, so it is not matched: "nem a tela de acessibilidade geral").
  const withName = texts.filter((t) => t.includes("wardyou"));
  if (
    has(markers.serviceDescription.map(markerSnippet)) ||
    withName.some((t) => t.length <= 60 && USE_PREFIXES.some((p) => t.startsWith(p))) ||
    withName.some((t) => t.length <= 80 && STOP_PREFIXES.some((p) => t.startsWith(p)))
  ) {
    return "accessibility";
  }

  // App info (and its storage sub-page): the app name + a button that can
  // stop, remove or wipe the app.
  if (texts.some((t) => t.length <= 40 && DANGER_BUTTONS.includes(stripTail(t)))) return "app-info";

  return null;
}

// --- Trusted window (WardYou itself opened App info) -------------------------
//
// WardYou's own "fix this permission" shortcuts (MIUI battery saver, pop-up
// windows, a location/notification permission the system no longer asks for)
// land on App info. Blocking that page outright locked the child out of the
// very setup the protection card asks for. So for ~60s after the APP opened it,
// App info itself passes, and only the CONFIRMATION of the dangerous action is
// refused: the "Force stop?" / "Delete app data?" dialog. Those dialogs do not
// carry the app name, hence a separate classifier with no name gate.

// Dialog titles / leading words (normalized; "?" checked on the raw text).
const CONFIRM_TITLES = [
  "forcar parada",
  "force stop",
  "forzar detencion",
  "forzar la detencion",
  "quieres forzar la detencion",
  "forcer l arret",
  "limpar dados",
  "excluir dados",
  "apagar dados",
  "clear data",
  "clear app data",
  "delete app data",
  "borrar datos",
  "eliminar datos",
  "effacer les donnees",
  "supprimer les donnees",
];

// Dialog bodies ("If you force stop an app, it may misbehave.") -- caught even
// where an OEM title drops the "?".
const CONFIRM_BODIES = [
  "se voce forcar a parada",
  "se forcar a parada",
  "forcar a parada de um app",
  "if you force stop",
  "si fuerzas la detencion",
  "si fuerza la detencion",
  "si vous forcez l arret",
  "all this app s data will be deleted",
  "todos os dados deste app",
  "todos los datos de esta aplicacion",
  "toutes les donnees de cette application",
];

/** Does this window show the confirmation of force-stop / clear-data? */
export function isDangerConfirmation(rawTexts: string[]): boolean {
  for (const raw of rawTexts) {
    const t = normalizeScreenText(raw).replace(/^[¿¡]+\s*/u, "");
    if (!t || t.length > 120) continue;
    if (CONFIRM_BODIES.some((b) => t.startsWith(b))) return true;
    if (t.length <= 60 && raw.trim().endsWith("?")) {
      const head = stripTail(t);
      if (CONFIRM_TITLES.some((p) => head === p || startsWithWord(head, p))) return true;
    }
  }
  return false;
}

/**
 * What the guard does with a window, given whether WardYou itself opened App
 * info moments ago (`trusted`). Screens that switch protection off by other
 * means (accessibility detail, device admin, uninstall) are never trusted.
 */
export function guardDecision(
  rawTexts: string[],
  kind: GuardKind,
  markers: GuardMarkers,
  trusted: boolean,
): GuardScreen | "confirm" | null {
  const screen = classifyGuardScreen(rawTexts, kind, markers);
  if (!trusted || kind !== "settings") return screen;
  if (screen !== null && screen !== "app-info") return screen;
  return isDangerConfirmation(rawTexts) ? "confirm" : null;
}
