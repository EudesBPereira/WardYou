import { test } from "node:test";
import assert from "node:assert/strict";
import { isUncountedPackage, countableRows, usagePerPhone } from "./usageCounting.js";

test("launchers, systemui, settings and WardYou nao contam como tempo de tela", () => {
  for (const p of [
    "com.miui.home",
    "com.android.launcher3",
    "com.sec.android.app.launcher",
    "com.google.android.apps.nexuslauncher",
    "com.android.systemui",
    "android",
    "com.android.settings",
    "com.android.intentresolver",
    "com.google.android.providers.media.module",
    "com.wardyou.app",
  ]) {
    assert.equal(isUncountedPackage(p), true, p);
  }
});

test("apps de verdade continuam contando", () => {
  for (const p of ["com.google.android.youtube", "com.supercell.clashofclans", "com.whatsapp", "com.android.chrome", "com.miui.calculator"]) {
    assert.equal(isUncountedPackage(p), false, p);
  }
});

test("countableRows reproduz o caso do campo: 93 min viram 1", () => {
  const rows = [
    { AppPackageName: "com.miui.home", UsedMinutes: 90 },
    { AppPackageName: "com.android.settings", UsedMinutes: 2 },
    { AppPackageName: "com.miui.calculator", UsedMinutes: 1 },
  ];
  assert.equal(countableRows(rows).reduce((s, r) => s + r.UsedMinutes, 0), 1);
});

test("o mesmo celular com dois registros conta uma vez so; dois celulares somam", () => {
  const row = (DeviceName: string, UsedMinutes: number, day = "2026-12-21") => ({
    AppPackageName: "com.android.chrome",
    UsedMinutes,
    UsageDate: new Date(`${day}T00:00:00Z`),
    devices: { DeviceName, Platform: "Android" },
  });
  const total = (rows: ReturnType<typeof row>[]) => usagePerPhone(rows).reduce((s, r) => s + r.UsedMinutes, 0);
  assert.equal(total([row("Redmi", 10), row("Redmi ", 12)]), 12);
  assert.equal(total([row("Redmi", 10), row("Galaxy", 12)]), 22);
  assert.equal(total([row("Redmi", 10, "2026-12-20"), row("Redmi", 12)]), 22);
});
