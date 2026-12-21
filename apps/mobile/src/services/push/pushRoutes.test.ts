import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { isTabRoute, routeForPush } from "./pushRoutes.ts";

test("cada aviso abre a tela onde se resolve", () => {
  assert.equal(routeForPush({ type: "elder-inactivity", elderUserId: "e1" }), "/elder/e1");
  assert.equal(routeForPush({ type: "app-access", childUserId: "c1" }), "/parental/c1");
  assert.equal(routeForPush({ type: "trip", travelGroupId: "t1" }), "/trips/t1");
  assert.equal(routeForPush({ type: "elder-medication" }), "/(tabs)");
  assert.equal(routeForPush({ type: "desconhecido" }), null);
  assert.equal(routeForPush(undefined), null);
});

test("id ausente ou estranho nao vira rota quebrada", () => {
  assert.equal(routeForPush({ type: "trip" }), "/trips");
  assert.equal(routeForPush({ type: "elder-inactivity", elderUserId: "../settings" }), "/elder");
});

test("aviso que abre uma aba volta para as abas, sem empilhar outra copia", () => {
  assert.equal(isTabRoute(routeForPush({ type: "sos" })!), true);
  assert.equal(isTabRoute(routeForPush({ type: "task-created" })!), true);
  assert.equal(isTabRoute(routeForPush({ type: "trip", travelGroupId: "t1" })!), false);
  assert.equal(isTabRoute(routeForPush({ type: "new-app", childUserId: "c1" })!), false);
});

// Pushes silenciosas (sem notificacao para tocar).
const SILENT = new Set(["parental-sync", "parental-release", "zones-sync", "trip-resume", "ring-device"]);

test("todo tipo de push que a API envia tem destino", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) files.push(p);
    }
  };
  walk(join(import.meta.dirname, "../../../../api/src"));
  const types = new Set<string>();
  for (const f of files) {
    for (const m of readFileSync(f, "utf8").matchAll(/(?<![a-z])data(?::|\s*=)\s*\{\s*type:\s*"([\w-]+)"/g)) types.add(m[1]);
  }
  assert.ok(types.size >= 15, `extracao encontrou so ${types.size} tipos`);
  const missing = [...types].filter((t) => !SILENT.has(t) && routeForPush({ type: t }) === null);
  assert.deepEqual(missing, []);
});
