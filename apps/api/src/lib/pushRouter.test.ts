import { test } from "node:test";
import assert from "node:assert/strict";
import { dispatchToDevicesReport, type ProviderSender, type ProviderResult } from "./pushRouter.js";

const msg = { title: "", body: "", dataOnly: true };
const sender = (configured: boolean, result: ProviderResult | "throw"): ProviderSender => ({
  configured,
  send: async () => {
    if (result === "throw") throw new Error("boom");
    return result;
  },
});
const dev = (Id: string, Platform: string, PushToken: string | null = "tok") => ({ Id, Platform, PushToken });

test("report conta aceitos, falhas, tokens mortos e provedor ausente", async () => {
  const r = await dispatchToDevicesReport(
    [dev("a", "Android"), dev("b", "Android"), dev("c", "iOS"), dev("d", "Android", null)],
    msg,
    { fcm: sender(true, "ok"), apns: sender(false, "ok") },
  );
  assert.deepEqual(r, { invalid: [], accepted: 2, failed: 0, skipped: 1 });
});

test("report: invalid-token entra em invalid; erro/throw conta como falha e nunca como invalido", async () => {
  const inv = await dispatchToDevicesReport([dev("a", "Android")], msg, { fcm: sender(true, "invalid-token"), apns: sender(true, "ok") });
  assert.deepEqual(inv, { invalid: ["a"], accepted: 0, failed: 0, skipped: 0 });
  const thrown = await dispatchToDevicesReport([dev("a", "Android")], msg, { fcm: sender(true, "throw"), apns: sender(true, "ok") });
  assert.deepEqual(thrown, { invalid: [], accepted: 0, failed: 1, skipped: 0 });
  const failed = await dispatchToDevicesReport([dev("a", "Android")], msg, { fcm: sender(true, "failed"), apns: sender(true, "ok") });
  assert.equal(failed.failed, 1);
});
