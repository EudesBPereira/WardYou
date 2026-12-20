import { useEffect } from "react";
import { Platform } from "react-native";
import { router } from "expo-router";
import i18next from "i18next";
import { useMocks } from "@/lib/env";
import { storage } from "@/lib/storage";
import { apiClient } from "@/services/api/client";
import { useSession } from "@/stores/session";
import type { DeviceDto } from "@/features/devices/queries";
import { registerForPush, pushSupported, usePushGrantNonce } from "./pushService";
import { registerPushBackgroundTask } from "./pushBackgroundTask";
import { handleSosAckPush } from "@/features/sos/ackStore";
import { handleRingPush } from "@/features/ring/ringDevice";

function deviceLabel(): string {
  try {
    const Device = require("expo-device");
    return Device.deviceName || Device.modelName || "Meu aparelho";
  } catch {
    return "Meu aparelho";
  }
}

/** Route a tapped notification to the relevant screen based on its `data.type`. */
function handleNotificationData(data: Record<string, unknown> | undefined) {
  const type = typeof data?.type === "string" ? data.type : "";
  try {
    if (type === "family-join" || type === "membership-approved") router.navigate("/family" as never);
    else if (type === "sos" || type === "sos_acknowledged") {
      // "Pedro viu e esta indo": guarda o reconhecimento para a tela de SOS.
      handleSosAckPush(data);
      router.navigate("/sos" as never);
    }
    // Pedidos de tempo extra e tarefas concluidas moram na home do responsavel
    // ("Aguardando voce"); alertas de protecao/silencio tambem aparecem no hero.
    else if (
      type === "extra-time" ||
      type === "task-completion" ||
      type === "protection-off" ||
      type === "child-silent"
    )
      router.navigate("/(tabs)" as never);
    else if (type === "task-created") router.navigate("/tasks" as never);
    // App novo no aparelho da crianca: direto para a lista de apps dela, onde
    // o responsavel libera ou mantem bloqueado.
    else if (type === "new-app" && typeof data?.childUserId === "string")
      router.navigate(`/parental/${data.childUserId}/apps` as never);
    // Chegou/saiu de uma zona: o mapa da familia mostra onde a pessoa esta agora.
    else if (type === "zone") router.navigate("/family-map" as never);
    else if (type === "extra-time-decided" || type === "task-reviewed") router.navigate("/(tabs)" as never);
  } catch {
    /* navigation best-effort */
  }
}

/**
 * While authenticated, ensures this install has a device row, obtains the FCM
 * token and registers it (`PUT /devices/push-token`) so the server can push to
 * it. Also wires the foreground display + tap-to-navigate handlers. All
 * best-effort — a failure never blocks the app. Mount once near the app root.
 */
export function usePushRegistration() {
  const status = useSession((s) => s.status);
  const userId = useSession((s) => s.session?.userId);
  // Sobe quando o pedido de notificacao e concedido depois do priming.
  const grantNonce = usePushGrantNonce((s) => s.nonce);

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
        const data = (response as { notification?: { request?: { content?: { data?: Record<string, unknown> } } } })
          ?.notification?.request?.content?.data;
        handleNotificationData(data);
      });
      // Cold start: the app was fully closed and got launched by tapping the
      // notification. addNotificationResponseReceivedListener only fires for
      // taps handled while JS is already running (foreground/background) —
      // a terminated-app launch is delivered here instead and would
      // otherwise be silently dropped, always landing on the generic Home.
      Notifications.getLastNotificationResponseAsync()
        .then((response: unknown) => {
          const data = (response as { notification?: { request?: { content?: { data?: Record<string, unknown> } } } })
            ?.notification?.request?.content?.data;
          if (data) handleNotificationData(data);
        })
        .catch(() => {});
    } catch {
      /* expo-notifications unavailable */
    }
    return () => {
      sub?.remove();
      receivedSub?.remove();
    };
  }, []);

  // Token registration (re-runs when the signed-in user changes).
  useEffect(() => {
    if (useMocks || !pushSupported || status !== "authenticated" || !userId) return;
    let cancelled = false;
    (async () => {
      // `prompt: false`: nada de pedido a frio no primeiro render. Se a
      // permissao ainda nao existe, o priming (FirstRunPriming / cartao de
      // protecao) explica e pede; ao conceder, `grantNonce` re-roda este efeito.
      const token = await registerForPush({ prompt: false });
      if (cancelled || !token) return;

      const key = `wardyou_push_device_${userId}`;
      let deviceId = await storage.getItem(key);
      if (!deviceId) {
        const device = await apiClient.post<DeviceDto>("/api/v1/devices", {
          deviceName: deviceLabel(),
          platform: Platform.OS,
        });
        deviceId = device.id;
        await storage.setItem(key, deviceId);
      }

      try {
        await apiClient.put("/api/v1/devices/push-token", {
          deviceId,
          pushToken: token,
          pushLanguage: i18next.language,
        });
      } catch {
        // The device row was likely removed server-side — forget it so the
        // next launch recreates one instead of failing forever.
        await storage.removeItem(key);
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [status, userId, grantNonce]);
}
