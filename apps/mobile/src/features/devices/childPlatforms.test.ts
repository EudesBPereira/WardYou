import { test } from "node:test";
import assert from "node:assert/strict";
import { isIosDevicePlatform, summarizeMemberPlatforms } from "./childPlatforms.ts";

test("isIosDevicePlatform: tolera caixa e espacos, rejeita o resto", () => {
  assert.equal(isIosDevicePlatform("iOS"), true);
  assert.equal(isIosDevicePlatform(" ios "), true);
  assert.equal(isIosDevicePlatform("Android"), false);
  assert.equal(isIosDevicePlatform(null), false);
  assert.equal(isIosDevicePlatform(undefined), false);
});

test("summarizeMemberPlatforms: iPhone sozinho e iosOnly", () => {
  const m = summarizeMemberPlatforms([{ userId: "a", platform: "iOS" }]);
  assert.deepEqual(m.get("a"), { ios: true, android: false, iosOnly: true });
});

test("summarizeMemberPlatforms: iPhone + Android nao e iosOnly (ha onde proteger)", () => {
  const m = summarizeMemberPlatforms([
    { userId: "a", platform: "iOS" },
    { userId: "a", platform: "Android" },
  ]);
  assert.deepEqual(m.get("a"), { ios: true, android: true, iosOnly: false });
});

test("summarizeMemberPlatforms: so Android nao marca iOS; sem aparelho nao aparece", () => {
  const m = summarizeMemberPlatforms([{ userId: "b", platform: "Android" }]);
  assert.deepEqual(m.get("b"), { ios: false, android: true, iosOnly: false });
  assert.equal(m.get("c"), undefined);
});

test("summarizeMemberPlatforms: plataforma desconhecida nao conta como nada", () => {
  const m = summarizeMemberPlatforms([{ userId: "d", platform: "Windows" }]);
  assert.deepEqual(m.get("d"), { ios: false, android: false, iosOnly: false });
});
