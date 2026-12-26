import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PUSH_CATALOG,
  PUSH_LANGS,
  groupDevicesByLanguage,
  languageOfDeviceValue,
  messagesPerLanguage,
  placeholdersOf,
  renderPush,
  resolvePushLanguage,
  word,
  type PushKey,
  type PushSpec,
} from "./pushMessages.js";

const keys = Object.keys(PUSH_CATALOG) as PushKey[];

test("catalogo: toda chave tem os 4 idiomas, nao vazios, com os mesmos {{parametros}}", () => {
  assert.ok(keys.length > 40);
  for (const key of keys) {
    for (const part of ["title", "body"] as const) {
      const texts = PUSH_CATALOG[key][part] as Record<string, string>;
      assert.deepEqual(Object.keys(texts).sort(), [...PUSH_LANGS].sort(), `${key}.${part}: idiomas`);
      const reference = placeholdersOf(texts.pt);
      for (const lang of PUSH_LANGS) {
        assert.ok(texts[lang].trim().length > 0, `${key}.${part}.${lang} vazio`);
        assert.deepEqual(placeholdersOf(texts[lang]), reference, `${key}.${part}.${lang}: parametros diferentes do pt`);
      }
    }
  }
});

test("catalogo: so ha titulo com texto ou titulo que e so um parametro", () => {
  for (const key of keys) {
    assert.ok(PUSH_CATALOG[key].title.pt.trim().length > 0, key);
  }
});

test("renderPush: o portugues original sai exatamente como antes", () => {
  assert.deepEqual(renderPush("sos.triggered", { name: "Ana" }, "pt"), { title: "🆘 SOS acionado", body: "Ana precisa de ajuda." });
  assert.equal(
    renderPush("trip.lowBattery", { name: "Ana", level: 12, time: "14:05" }, "pt").body,
    "Ana está com 12% de bateria (às 14:05). O WardYou passou a economizar para durar mais.",
  );
  assert.equal(renderPush("extra.requested", { name: "Leo", minutes: 15 }, "pt").body, "Leo pediu +15 min de tela.");
  assert.equal(
    renderPush("task.created", { task: "Arrumar o quarto", minutes: 20 }, "pt").body,
    '"Arrumar o quarto" — conclua e ganhe +20 min.',
  );
  assert.equal(
    renderPush("account.deletedChildSelf", { name: "Leo" }, "pt").body,
    "Leo teve a conta excluída no próprio aparelho. A proteção deste aparelho foi encerrada.",
  );
  assert.equal(
    renderPush("family.removed", { family: "Silva" }, "pt").body,
    "Um administrador tirou você de “Silva”. Essa família não vê mais seus dados.",
  );
});

test("renderPush: idiomas e horario HH:mm igual em todos", () => {
  const p = { name: "Ana", level: 9, time: "07:30" };
  for (const lang of PUSH_LANGS) {
    const r = renderPush("trip.lowBattery", p, lang);
    assert.ok(r.body.includes("07:30"), lang);
    assert.ok(r.body.includes("Ana"), lang);
    assert.ok(!r.body.includes("{{"), lang);
  }
  assert.equal(renderPush("sos.triggered", { name: "Ana" }, "en").body, "Ana needs help.");
  assert.equal(renderPush("sos.triggered", { name: "Ana" }, "es").title, "🆘 SOS activado");
  assert.equal(renderPush("sos.triggered", { name: "Ana" }, "fr").body, "Ana a besoin d'aide.");
});

test("renderPush: nome ausente vira palavra localizada; param faltando fica visivel, nao 'undefined'", () => {
  assert.equal(renderPush("elder.checkedIn", { name: word("yourRelative") }, "pt").body, "Seu familiar confirmou que está bem hoje.");
  assert.equal(renderPush("elder.checkedIn", { name: word("yourRelative") }, "en").body, "Your family member confirmed being OK today.");
  assert.equal(renderPush("elder.checkedIn", {}, "pt").body, "{{name}} confirmou que está bem hoje.");
});

test("idioma: valor legado so com idioma, 'idioma|fuso', desconhecido -> en, ausente -> en", () => {
  assert.equal(resolvePushLanguage("pt"), "pt");
  assert.equal(resolvePushLanguage("fr"), "fr");
  assert.equal(resolvePushLanguage("pt|America/Sao_Paulo"), "pt");
  assert.equal(resolvePushLanguage("es|America/Mexico_City"), "es");
  assert.equal(resolvePushLanguage("EN-US"), "en");
  assert.equal(resolvePushLanguage("pt-BR|America/Sao_Paulo"), "pt");
  assert.equal(resolvePushLanguage("de"), "en");
  assert.equal(resolvePushLanguage("ja|Asia/Tokyo"), "en");
  assert.equal(resolvePushLanguage(null), "en");
  assert.equal(resolvePushLanguage(undefined), "en");
  assert.equal(resolvePushLanguage(""), "en");
  assert.equal(resolvePushLanguage("|Europe/Paris"), "en"); // so fuso: idioma nao informado
  assert.equal(languageOfDeviceValue(null), null);
  assert.equal(languageOfDeviceValue("de"), "en");
});

const dev = (Id: string, UserId: string, PushLanguage: string | null, seen = 0) => ({
  Id,
  UserId,
  PushLanguage,
  LastSeenAt: seen ? new Date(seen) : null,
});

test("agrupamento: cada aparelho no idioma dele, mesmo do mesmo usuario", () => {
  const groups = groupDevicesByLanguage([
    dev("a", "u1", "pt|America/Sao_Paulo"),
    dev("b", "u1", "en"),
    dev("c", "u2", "fr|Europe/Paris"),
    dev("d", "u3", "de"),
    dev("e", "u4", null),
  ]);
  const ids = (l: string) => (groups.get(l as never) ?? []).map((d) => d.Id).sort();
  assert.deepEqual(ids("pt"), ["a"]);
  assert.deepEqual(ids("en"), ["b", "d", "e"]);
  assert.deepEqual(ids("fr"), ["c"]);
  assert.deepEqual(ids("es"), []);
});

test("agrupamento: aparelho sem idioma herda o do aparelho mais recente do mesmo usuario", () => {
  const groups = groupDevicesByLanguage([
    dev("old", "u1", "es", 1000),
    dev("new", "u1", "fr", 2000),
    dev("blank", "u1", null),
    dev("other", "u2", null),
  ]);
  assert.deepEqual((groups.get("fr") ?? []).map((d) => d.Id).sort(), ["blank", "new"]);
  assert.deepEqual((groups.get("es") ?? []).map((d) => d.Id), ["old"]);
  assert.deepEqual((groups.get("en") ?? []).map((d) => d.Id), ["other"]);
});

test("remetente: um spec vira uma mensagem por idioma, e `data`/prioridade passam intactos", () => {
  const spec: PushSpec = {
    key: "sos.triggered",
    params: { name: "Ana" },
    data: { type: "sos", sosId: "s1" },
    highPriority: true,
  };
  const out = messagesPerLanguage([dev("a", "u1", "pt|America/Sao_Paulo"), dev("b", "u2", "en"), dev("c", "u3", "es")], spec);
  assert.equal(out.length, 3);
  const byTitle = Object.fromEntries(out.map((o) => [o.message.title, o.devices.map((d) => d.Id)]));
  assert.deepEqual(byTitle, { "🆘 SOS acionado": ["a"], "🆘 SOS triggered": ["b"], "🆘 SOS activado": ["c"] });
  for (const o of out) {
    assert.deepEqual(o.message.data, { type: "sos", sosId: "s1" });
    assert.equal(o.message.highPriority, true);
    assert.equal(o.message.dataOnly, undefined);
  }
});

test("remetente: push literal (silencioso) vai a todos os aparelhos em um unico grupo, sem mexer", () => {
  const silent = { title: "", body: "", dataOnly: true, data: { type: "parental-sync" } };
  const devices = [dev("a", "u1", "pt"), dev("b", "u2", "en")];
  const out = messagesPerLanguage(devices, silent);
  assert.equal(out.length, 1);
  assert.equal(out[0].message, silent);
  assert.equal(out[0].devices.length, 2);
});
