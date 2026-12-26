import { streetLine } from "@/lib/regional";
import { withoutRelock } from "@/stores/appLock";
import { Platform } from "react-native";
import * as AppBlock from "@modules/app-block";
import { create } from "zustand";
import { ensureDisclosure } from "@/features/disclosure/disclosureStore";
import { askSystemThenSettings } from "@/lib/permissionAsk";

/**
 * Sobe quando um pedido de permissao de localizacao termina (concedido ou
 * nao). Os efeitos da raiz que agora so VERIFICAM a permissao (broadcast da
 * viagem, presenca) dependem disto para religar logo depois do "Permitir",
 * em vez de esperar a proxima mudanca de viagem.
 */
export const useLocationGrantNonce = create<{ nonce: number; bump: () => void }>((set) => ({
  nonce: 0,
  bump: () => set((s) => ({ nonce: s.nonce + 1 })),
}));

export interface Coords {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

// Fallback coordinate (São Paulo) so web screens always render a map/position
// even without a real GPS fix.
const FALLBACK: Coords = { latitude: -23.5505, longitude: -46.6333 };

/** Ask for foreground location permission only when not already granted —
 *  re-requesting on every read causes visible status-bar churn on some OEMs.
 *
 *  `prompt: false` so LE o estado e nunca abre o pedido do sistema: usado pelas
 *  leituras automaticas (abrir a home, efeito de viagem), que antes disparavam o
 *  pedido a frio no primeiro render, sem explicar o porque. O pedido vem de um
 *  gesto do usuario ou do priming (`requestLocationWithPriming`). */
async function ensureNativePermission(prompt = true): Promise<boolean> {
  const Location = require("expo-location");
  const current = await Location.getForegroundPermissionsAsync();
  if (current.status === "granted") return true;
  // Sem gate por `canAskAgain`: no Android ele mente apos um dialogo fechado
  // sem resposta (lib/permissionAsk). Se o sistema nao puder mais perguntar, o
  // pedido volta negado na hora, sem efeito colateral.
  if (!prompt) return false;
  const asked = await withoutRelock<{ status: string }>(() => Location.requestForegroundPermissionsAsync());
  useLocationGrantNonce.getState().bump();
  return asked.status === "granted";
}

/**
 * Cross-platform current position.
 * - Native: expo-location (asks permission once, real GPS).
 * - Web: browser geolocation if available, else a mock coordinate.
 *
 * `prompt` (padrao `true`): quem chama por gesto do usuario (SOS, "usar minha
 * localizacao" nas zonas) mantem o pedido. Leituras automaticas passam
 * `{ prompt: false }`.
 */
export async function getCurrentPosition({ prompt = true }: { prompt?: boolean } = {}): Promise<Coords | null> {
  if (Platform.OS === "web") {
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      return new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (p) =>
            resolve({
              latitude: p.coords.latitude,
              longitude: p.coords.longitude,
              accuracy: p.coords.accuracy,
            }),
          () => resolve(FALLBACK),
          { timeout: 5000 },
        );
      });
    }
    return FALLBACK;
  }

  // Lazily required so the web bundle never pulls the native-only path.
  const Location = require("expo-location");
  if (!(await ensureNativePermission(prompt))) return null;
  const pos = await Location.getCurrentPositionAsync({});
  return {
    latitude: pos.coords.latitude,
    longitude: pos.coords.longitude,
    accuracy: pos.coords.accuracy ?? undefined,
  };
}

/** Position the phone already had, at most 2 minutes old; null when there is
 *  none. Instant (no GPS): the SOS uses it when a fresh fix does not come. */
export async function getRecentPosition(): Promise<Coords | null> {
  if (Platform.OS === "web") return null;
  try {
    const Location = require("expo-location");
    const pos = await Location.getLastKnownPositionAsync({ maxAge: 120_000, requiredAccuracy: 300 });
    if (!pos) return null;
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy ?? undefined,
    };
  } catch {
    return null;
  }
}

/** Center for a new safety zone: the position the phone already has, or a new
 *  fix within 12 s. null when neither exists — the caller must SAY so; it used
 *  to fall back to downtown São Paulo and the zone was silently useless. */
export async function getZoneCenter(): Promise<Coords | null> {
  const recent = await getRecentPosition();
  if (recent) return recent;
  return Promise.race([
    getPositionSafe(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 12_000)),
  ]);
}

/** Address typed by the person → coordinates, by the phone's own geocoder.
 *  null when nothing matches or the service is unavailable. */
export async function findAddress(address: string): Promise<Coords | null> {
  if (Platform.OS === "web") return null;
  try {
    const Location = require("expo-location");
    // The geocoder needs the location permission on Android.
    if (!(await ensureNativePermission())) return null;
    const [hit] = await Location.geocodeAsync(address);
    return hit ? { latitude: hit.latitude, longitude: hit.longitude } : null;
  } catch {
    return null;
  }
}

/**
 * Position for an EMERGENCY alert: never throws. `getCurrentPosition` above
 * can, and does — `Location.getCurrentPositionAsync({})` rejects when location
 * services are off or no fix can be obtained, and carries no timeout of its
 * own, so it can also wait a very long time for a satellite lock.
 *
 * On a map screen either is survivable. On the SOS path it was not: awaiting
 * it BEFORE posting meant a GPS failure aborted the whole alert (the caller's
 * catch showed "could not send") and a slow fix delayed it indefinitely. A
 * duress situation happens indoors or inside a moving car — precisely where a
 * fix is slowest and least likely. The alert must leave regardless; the
 * coordinates enrich it, they are not a precondition for it.
 *
 * Returns null instead of raising. Deliberately has NO timeout: the caller
 * races it against its own head-start window and keeps this promise around to
 * attach a late fix once the device finally manages one.
 */
export async function getPositionSafe(): Promise<Coords | null> {
  try {
    return await getCurrentPosition();
  } catch {
    return null;
  }
}

/**
 * Device battery percentage (0-100), or null when unavailable/on web. The
 * family screens' "Bateria" column was always "—" because nothing ever read
 * it — expo-battery was installed but unused.
 */
export async function getBatteryPercent(): Promise<number | null> {
  if (Platform.OS === "web") return null;
  try {
    const Battery = require("expo-battery");
    const level = await Battery.getBatteryLevelAsync();
    if (typeof level !== "number" || level < 0) return null;
    return Math.round(level * 100);
  } catch {
    return null;
  }
}

/**
 * Short human-readable place for a coordinate ("Rua X · Bairro"), used for the
 * "Último lugar" column. Best-effort: reverse geocoding needs network and is
 * rate-limited by the OS, so a failure just means no label this round.
 */
export async function reverseGeocodeLabel(coords: Coords): Promise<string | null> {
  if (Platform.OS === "web") return null;
  try {
    const Location = require("expo-location");
    const results = await Location.reverseGeocodeAsync({
      latitude: coords.latitude,
      longitude: coords.longitude,
    });
    const first = results?.[0];
    if (!first) return null;
    // Prefer street + district; fall back to whatever the provider returned.
    const street = streetLine(first.street, first.streetNumber, first.formattedAddress);
    const area = first.district || first.subregion || first.city || null;
    const label = [street || null, area].filter(Boolean).join(" · ");
    return label ? label.slice(0, 120) : null;
  } catch {
    return null;
  }
}

export type LocationPermissionLevel = "always" | "foreground" | "denied";

/** Current location permission level without prompting (for reflecting state). */
export async function getLocationPermissionLevel(): Promise<LocationPermissionLevel> {
  if (Platform.OS === "web") {
    return typeof navigator !== "undefined" && navigator.geolocation ? "always" : "denied";
  }
  const Location = require("expo-location");
  const fg = await Location.getForegroundPermissionsAsync();
  if (fg.status !== "granted") return "denied";
  const bg = await Location.getBackgroundPermissionsAsync();
  return bg.status === "granted" ? "always" : "foreground";
}

export interface LocationAlwaysResult {
  level: LocationPermissionLevel;
  /** A pessoa respondeu "Agora não" a divulgacao do segundo plano. Quem chama
   *  NAO deve empurra-la para os Ajustes do sistema logo em seguida: isso seria
   *  contornar a recusa que ela acabou de dar. (Quando ela ACEITA e o sistema
   *  nao mostra mais o pedido, esta funcao ja abre os Ajustes do app.) */
  declined: boolean;
}

/**
 * Request "allow all the time" location: foreground first, then background.
 * On Android 11+ the background grant is a separate OS prompt (often routed to
 * settings). Returns the level actually obtained.
 *
 * DIVULGACAO EM DESTAQUE (Play, GP-16): antes de QUALQUER pedido de segundo
 * plano -- inclusive o que o Android 11+ resolve abrindo os Ajustes -- a tela
 * `backgroundLocation` e exibida e exige "Concordo e continuar". Recusar nao
 * quebra nada: devolve o nivel que ja existe e nao abre pedido algum.
 *
 * Este e o UNICO caminho que pede segundo plano; as tarefas de viagem e de
 * presenca (tripLocationTracking / presenceLocationTracking) nao pedem mais
 * nada de dentro de efeitos.
 */
export async function requestLocationAlways(): Promise<LocationAlwaysResult> {
  try {
    return await requestLocationAlwaysInner();
  } finally {
    useLocationGrantNonce.getState().bump();
  }
}

async function requestLocationAlwaysInner(): Promise<LocationAlwaysResult> {
  if (Platform.OS === "web") {
    return { level: typeof navigator !== "undefined" && navigator.geolocation ? "always" : "denied", declined: false };
  }
  const Location = require("expo-location");
  const fg = await Location.getForegroundPermissionsAsync();
  let fgGranted = fg.status === "granted";
  if (!fgGranted) {
    // Gesto do usuario: se o sistema nao mostrar o dialogo, os Ajustes do app.
    const res = await askSystemThenSettings(
      () => withoutRelock<{ status: string }>(() => Location.requestForegroundPermissionsAsync()),
      () => AppBlock.openAppSettings(),
    );
    fgGranted = res.status === "granted";
  }
  if (!fgGranted) return { level: "denied", declined: false };

  const bg = await Location.getBackgroundPermissionsAsync();
  if (bg.status === "granted") return { level: "always", declined: false };

  if (!(await ensureDisclosure("backgroundLocation"))) {
    return { level: "foreground", declined: true };
  }
  let bgGranted = false;
  if (bg.canAskAgain) {
    bgGranted = (await withoutRelock<{ status: string }>(() => Location.requestBackgroundPermissionsAsync())).status === "granted";
  } else {
    // Negativa permanente: o sistema nao mostra mais o pedido, so os Ajustes do
    // app resolvem. Depois da divulgacao aceita, leva a pessoa para la.
    AppBlock.openAppSettings();
  }
  return { level: bgGranted ? "always" : "foreground", declined: false };
}

/** Compat: so o nivel obtido. Ver `requestLocationAlways` para a recusa. */
export async function requestLocationAlwaysPermission(): Promise<LocationPermissionLevel> {
  return (await requestLocationAlways()).level;
}

export type StopWatching = () => void;

/**
 * Continuous position watch. One steady subscription keeps the OS location
 * indicator on (instead of blinking every time a one-shot fix powers the GPS
 * up and down) and delivers fresher coords for live trip sharing.
 * Returns a stop function; `onCoords` fires on every update.
 */
export async function watchPosition(onCoords: (coords: Coords) => void): Promise<StopWatching | null> {
  if (Platform.OS === "web") {
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      const id = navigator.geolocation.watchPosition(
        (p) =>
          onCoords({
            latitude: p.coords.latitude,
            longitude: p.coords.longitude,
            accuracy: p.coords.accuracy,
          }),
        () => onCoords(FALLBACK),
        { enableHighAccuracy: false, maximumAge: 15_000 },
      );
      return () => navigator.geolocation.clearWatch(id);
    }
    onCoords(FALLBACK);
    return null;
  }

  const Location = require("expo-location");
  // Sem pedido: o unico consumidor e o broadcast da viagem, montado num efeito
  // da raiz. A permissao vem do gesto de entrar/iniciar a viagem ou do cartao
  // de compartilhamento -- nunca deste efeito.
  if (!(await ensureNativePermission(false))) return null;
  // Live-sharing cadence (only consumer is the trip broadcast): fresh fix
  // every ~5s while the app is foregrounded, so the 10s post timer never
  // ships a stale coordinate.
  const sub = await Location.watchPositionAsync(
    {
      accuracy: Location.Accuracy.High,
      timeInterval: 5_000,
      distanceInterval: 0,
    },
    (pos: { coords: { latitude: number; longitude: number; accuracy: number | null } }) =>
      onCoords({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: pos.coords.accuracy ?? undefined,
      }),
  );
  return () => sub.remove();
}
