import { AppRegistry, Platform } from "react-native";
import { useSession } from "@/stores/session";
import { sendBlockRequests } from "./blockRequests";

/** Started by AppBlockRequestService.kt when the child taps "ask" on the block
 *  panel with WardYou closed. Imported by index.js: the task must be registered
 *  before the native side asks for it. */
if (Platform.OS === "android") {
  AppRegistry.registerHeadlessTask("wardyou-block-requests", () => async () => {
    await useSession.getState().hydrate();
    const userId = useSession.getState().session?.userId;
    if (userId) await sendBlockRequests(userId);
  });
}
