import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldRetrySos, sosRetryDelay, SOS_NETWORK_RETRY_WINDOW_MS } from "./sosRetry.ts";

test("recusa do servidor (4xx) nunca e reenviada", () => {
  assert.equal(shouldRetrySos(1, "client", 0), false);
});

test("erro do servidor (5xx) tem poucas tentativas", () => {
  assert.equal(shouldRetrySos(3, "server", 0), true);
  assert.equal(shouldRetrySos(4, "server", 0), false);
});

test("sem rede, insiste durante toda a janela, nao por numero de tentativas", () => {
  assert.equal(shouldRetrySos(500, "network", SOS_NETWORK_RETRY_WINDOW_MS - 1), true);
  assert.equal(shouldRetrySos(1, "network", SOS_NETWORK_RETRY_WINDOW_MS), false);
});

test("intervalos crescem e depois ficam fixos em 15 s", () => {
  assert.deepEqual([1, 2, 3, 4, 40].map(sosRetryDelay), [2000, 5000, 10000, 15000, 15000]);
});
