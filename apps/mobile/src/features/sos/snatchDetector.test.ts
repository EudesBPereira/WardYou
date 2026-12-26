import { test } from "node:test";
import assert from "node:assert/strict";
import { createSnatchDetector, type SnatchVerdict } from "./snatchDetector.ts";

// Same synthetic signals as SnatchDetectorTest.kt: they check the rules, not the calibration.
function rec(step = 62) {
  const feedOne = createSnatchDetector();
  const r = {
    t: 10_000,
    verdicts: [] as SnatchVerdict[],
    feed(g: number) {
      const v = feedOne(r.t, g);
      if (v) r.verdicts.push(v);
      r.t += step;
    },
    hold(ms: number, g = 1) {
      const end = r.t + ms;
      while (r.t < end) r.feed(g + (Math.floor(r.t / step) % 2 === 0 ? 0.01 : 0));
    },
    /** Oscillation around 1G: amp is half of the peak-to-peak swing. */
    move(ms: number, amp: number, hz = 2.7) {
      const end = r.t + ms;
      while (r.t < end) r.feed(Math.abs(1 + amp * Math.sin((2 * Math.PI * hz * r.t) / 1000)));
    },
    peaks(...gs: number[]) {
      gs.forEach((g) => r.feed(g));
    },
  };
  return r;
}

test("largar no sofa nao dispara", () => {
  const r = rec();
  r.hold(5000); r.hold(280, 0.1); r.peaks(4.5, 3.1, 2.9, 1.8, 0.6, 1.3); r.hold(5000);
  assert.deepEqual(r.verdicts, ["suspect", "discarded"]);
});

test("bater na mesa e parar nao dispara", () => {
  const r = rec();
  r.move(5000, 0.15); r.peaks(3.4, 3.0, 2.9, 1.4); r.hold(5000);
  assert.deepEqual(r.verdicts, ["suspect", "discarded"]);
});

test("cair e ser apanhado do chao nao dispara", () => {
  const r = rec();
  r.hold(5000); r.hold(400, 0.1); r.peaks(6, 3.5, 2.9); r.hold(900); r.move(1200, 0.3); r.move(4000, 0.2);
  assert.ok(!r.verdicts.includes("snatch"));
});

test("guardar no bolso com forca e sair andando nao dispara", () => {
  const r = rec();
  r.hold(5000); r.peaks(3, 2.9, 2.9); r.move(6000, 0.17, 1.8);
  assert.ok(!r.verdicts.includes("snatch"));
});

test("arrancar da mao e correr dispara uma vez, em 2,5 a 3 s", () => {
  const r = rec();
  r.move(5000, 0.12, 1.8); r.peaks(3.2, 4.1, 3.6);
  const pull = r.t;
  while (!r.verdicts.includes("snatch") && r.t < pull + 6000) r.move(62, 0.9);
  assert.deepEqual(r.verdicts, ["suspect", "snatch"]);
  assert.ok(r.t - pull >= 2300 && r.t - pull <= 3100, `demorou ${r.t - pull}`);
});

test("arrancar e fugir de moto (vibracao menor) dispara", () => {
  const r = rec();
  r.move(5000, 0.12, 1.8); r.peaks(3.2, 4.1, 3.6); r.move(4000, 0.3, 6);
  assert.ok(r.verdicts.includes("snatch"));
});

test("quem ja estava correndo nao dispara", () => {
  const r = rec();
  r.move(5000, 1);
  for (let i = 0; i < 5; i++) { r.peaks(3.1, 3.0, 2.9); r.move(1500, 1); }
  assert.ok(!r.verdicts.includes("snatch"));
});

test("sensor acelerado nao transforma um esbarrao em suspeita", () => {
  const r = rec(10);
  r.hold(5000); r.peaks(3, 3.4, 3.6, 3.3, 3); r.hold(3000);
  assert.deepEqual(r.verdicts, []);
});

test("roubo logo depois de uma queda descartada ainda e detectado", () => {
  const r = rec();
  r.hold(5000); r.hold(280, 0.1); r.peaks(4.5, 3.1, 2.9); r.hold(4000);
  r.peaks(3.2, 4.1, 3.6); r.move(4000, 0.9);
  assert.equal(r.verdicts.at(-1), "snatch");
});
