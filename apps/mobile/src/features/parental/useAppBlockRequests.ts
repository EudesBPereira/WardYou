import { useEffect } from "react";
import { Platform } from "react-native";
import { useSession } from "@/stores/session";
import * as AppBlock from "@modules/app-block";
import { sendBlockRequests } from "./blockRequests";

/**
 * Delivery of the block panel's requests while WardYou's interface is alive: on
 * the native poke, on mount and every 60s. With the app closed the same queue is
 * sent by blockRequestsTask.ts, and by the location task as a second chance.
 */
export function useAppBlockRequests(): void {
  const userId = useSession((s) => s.session?.userId);

  useEffect(() => {
    if (Platform.OS !== "android" || !userId) return;
    const run = () => void sendBlockRequests(userId);
    const unsubscribe = AppBlock.subscribeAppBlockPoke(run);
    run();
    const timer = setInterval(run, 60_000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [userId]);
}
