import { AppRegistry, Platform } from "react-native";
import { useSession } from "@/stores/session";
import { ackRing } from "@/features/ring/ringDevice";
import { sendBlockRequests } from "./blockRequests";

/** Started by AppBlockRequestService.kt when the child taps "ask" on the block
 *  panel with WardYou closed, or when "I'm fine" is tapped on the ring
 *  notification (`ringId`). Imported by index.js: the task must be registered
 *  before the native side asks for it. */
if (Platform.OS === "android") {
  AppRegistry.registerHeadlessTask("wardyou-block-requests", () => async (data?: { ringId?: string }) => {
    if (data?.ringId) {
      await ackRing(data.ringId, "dismissed");
      return;
    }
    await useSession.getState().hydrate();
    const userId = useSession.getState().session?.userId;
    if (userId) await sendBlockRequests(userId);
  });
}
