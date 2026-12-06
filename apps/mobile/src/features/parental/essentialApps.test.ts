import { test } from "node:test";
import assert from "node:assert/strict";
import { essentialGroup } from "./essentialApps.ts";

test("reconhece mensagens, mapas e telefone", () => {
  assert.equal(essentialGroup({ appPackageName: "com.whatsapp" }), "messages");
  assert.equal(essentialGroup({ appPackageName: "com.google.android.apps.maps" }), "maps");
  assert.equal(essentialGroup({ appPackageName: "com.samsung.android.dialer" }), "phone");
  assert.equal(essentialGroup({ appPackageName: "com.android.contacts" }), "phone");
});

test("escola vem de pacote conhecido ou da categoria Education", () => {
  assert.equal(essentialGroup({ appPackageName: "com.google.android.apps.classroom" }), "school");
  assert.equal(essentialGroup({ appPackageName: "br.com.escola.app", appCategory: "Education" }), "school");
});

test("camera so quando o pacote termina em camera", () => {
  assert.equal(essentialGroup({ appPackageName: "com.sec.android.app.camera" }), "camera");
  assert.equal(essentialGroup({ appPackageName: "com.fun.cameraplus" }), null);
});

test("app desconhecido nunca e sugerido", () => {
  assert.equal(essentialGroup({ appPackageName: "com.supercell.clashofclans", appCategory: "Games" }), null);
  assert.equal(essentialGroup({ appPackageName: "com.instagram.android", appCategory: "Social" }), null);
});
