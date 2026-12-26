import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { useMocks } from "@/lib/env";
import { storage } from "@/lib/storage";
import { ApiError, apiClient } from "@/services/api/client";
import { useSession } from "@/stores/session";
import type { DeviceDto } from "@/features/devices/queries";
import { registerForPush, pushSupported, usePushGrantNonce } from "./pushService";
import { registerPushBackgroundTask } from "./pushBackgroundTask";
import { openTab } from "@/services/navigation/openTab";
import { isTabRoute, routeForPush } from "./pushRoutes";
import { handleSosAckPush } from "@/features/sos/ackStore";
import { handleRingPush } from "@/features/ring/ringDevice";

function deviceLabel(): string {
  try {
    const Device = require("expo-device");
    return Device.deviceName || Device.modelName || Platform.OS;
  } catch {
    return Platform.OS;
  }
}

/**
 * IANA zone of this phone ("Europe/Lisbon"). The server computes each person's
 * "today" (daily limit, tasks, medication times...) in THIS zone; undefined when
 * the runtime cannot tell, and the server then falls back to its default.
 */
function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/** Zone last accepted by the server in this process (re-sent when it changes, e.g. after a flight). */
let lastSentZone: string | undefined;

/** Device row being created, per storage key: the registration re-runs when the language,
 *  timezone or permission changes, and two runs before the first answer would create two
 *  "phones" for one person (and count a child's usage twice). */
const creating = new Map<string, Promise<string>>();

async function deviceRow(key: string): Promise<string> {
  const known = await storage.getItem(key);
  if (known) return known;
  const pending = creating.get(key);
  if (pending) return pending;
  const p = (async () => {
    const device = await apiClient.post<DeviceDto>("/api/v1/devices", { deviceName: deviceLabel(), platform: Platform.OS });
    await storage.setItem(key, device.id);
    return device.id;
  })().finally(() => creating.delete(key));
  creating.set(key, p);
  return p;
}

/** Reopening the app in a live process returns the same last tap again. */
let lastTapId: string | undefined;

/** Route a tapped notification to the relevant screen (see pushRoutes.ts). */
function handleNotificationData(data: Record<string, unknown> | undefined) {
  try {
    // "Pedro viu e esta indo": guarda o reconhecimento para a tela de SOS.
    if (data?.type === "sos" || data?.type === "sos_acknowledged") handleSosAckPush(data);
    const route = routeForPush(data);
    if (route && isTabRoute(route)) openTab(route);
    else if (route) router.navigate(route as never);
  } catch {
    /* navigation best-effort */
  }
}

function handleTap(response: unknown) {
  const request = (
    response as { notification?: { request?: { identifier?: string; content?: { data?: Record<string, unknown> } } } } | null
  )?.notification?.request;
  if (!request || (request.identifier && request.identifier === lastTapId)) return;
  lastTapId = request.identifier;
  handleNotificationData(request.content?.data);
}

/**
 * While authenticated, ensures this install has a device row and tells the server
 * its language and timezone -- WITH the FCM token when notifications are allowed
 * (`PUT /devices/push-token`), without it otherwise (`PUT /devices/locale`): the
 * "today" of limits, tasks and medication must not depend on accepting push. Also wires the foreground
 * display + tap-to-navigate handlers. All best-effort — a failure never blocks the app. Mount once near the app root.
 */
export function usePushRegistration() {
  const status = useSession((s) => s.status);
  const userId = useSession((s) => s.session?.userId);
  // Sobe quando o pedido de notificacao e concedido depois do priming.
  const grantNonce = usePushGrantNonce((s) => s.nonce);
  // Bumps when the app returns to the foreground in a different timezone, so the
  // registration below runs again and tells the server.
  const [zoneNonce, setZoneNonce] = useState(0);
  // Language picked inside the app: pushes must follow it right away.
  const { i18n } = useTranslation();
  const language = i18n.language;
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && lastSentZone !== undefined && deviceTimeZone() !== lastSentZone) {
        setZoneNonce((n) => n + 1);
      }
    });
    return () => sub.remove();
  }, []);

  // Foreground display + tap handlers (set up once).
  useEffect(() => {
    if (useMocks || !pushSupported) return undefined;
    // Headless handler for silent data pushes (e.g. "trip-resume" restarts the
    // location service with the app killed). Idempotent.
    registerPushBackgroundTask();
    let sub: { remove: () => void } | undefined;
    let receivedSub: { remove: () => void } | undefined;
    try {
      const Notifications = require("expo-notifications");
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
      // Push de "sos_acknowledged" com o app ABERTO: guarda quem esta indo sem
      // precisar de toque (a tela de SOS le do store).
      receivedSub = Notifications.addNotificationReceivedListener?.((notification: unknown) => {
        const data = (notification as { request?: { content?: { data?: Record<string, unknown> } } })?.request
          ?.content?.data;
        handleSosAckPush(data);
        // "Sinal Alto" com o app aberto: a tarefa headless tambem dispara em primeiro
        // plano, mas este listener garante o toque; handleRingPush deduplica por ringId.
        if (data?.type === "ring-device") void handleRingPush(data);
      });
      sub = Notifications.addNotificationResponseReceivedListener((response: unknown) => {
        handleTap(response);
      });
      // Cold start: the app was fully closed and got launched by tapping the
      // notification. addNotificationResponseReceivedListener only fires for
      // taps handled while JS is already running (foreground/background) —
      // a terminated-app launch is delivered here instead and would
      // otherwise be silently dropped, always landing on the generic Home.
      Notifications.getLastNotificationResponseAsync()
        .then(handleTap)
        .catch(() => {});
    } catch {
      /* expo-notifications unavailable */
    }
    return () => {
      sub?.remove();
      receivedSub?.remove();
    };
  }, []);

  // Registration (re-runs when the user, the language or the timezone changes).
  useEffect(() => {
    if (useMocks || !pushSupported || status !== "authenticated" || !userId) return;
    let cancelled = false;
    (async () => {
      // `prompt: false`: nada de pedido a frio no primeiro render. Se a
      // permissao ainda nao existe, o priming (FirstRunPriming / cartao de
      // protecao) explica e pede; ao conceder, `grantNonce` re-roda este efeito.
      const token = await registerForPush({ prompt: false });
      if (cancelled) return;

      const key = `wardyou_push_device_${userId}`;
      const deviceId = await deviceRow(key);
      if (cancelled) return;

      try {
        const locale = { deviceId, pushLanguage: language, timeZone: deviceTimeZone() };
        if (token) await apiClient.put("/api/v1/devices/push-token", { ...locale, pushToken: token });
        else await apiClient.put("/api/v1/devices/locale", locale);
        lastSentZone = deviceTimeZone();
      } catch (e) {
        // Forget the row only when the server says it is not ours any more (the next
        // launch recreates it). Any failure used to do it: one launch without
        // internet made a second "phone", and the child's usage counted twice.
        if (e instanceof ApiError && (e.status === 403 || e.status === 404)) await storage.removeItem(key);
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [status, userId, grantNonce, zoneNonce, language]);
}
