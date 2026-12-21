import test from "node:test";
import assert from "node:assert/strict";
import { matchMedications } from "./medicationMatch.js";

const row = (Id: string, Name: string, Dosage: string | null = null) => ({ Id, Name, Dosage });
const ids = (r: { id: string | null }[]) => r.map((x) => x.id);

test("editar um remedio preserva o Id de todos", () => {
  const stored = [row("1", "Losartana", "50mg"), row("2", "Metformina")];
  assert.deepEqual(ids(matchMedications(stored, [{ id: "1", name: "Losartana potassica" }, { id: "2", name: "Metformina" }])), ["1", "2"]);
});

test("app antigo (sem id): casa por nome e dose, depois so por nome", () => {
  const stored = [row("1", "Losartana", "50mg"), row("2", "Losartana", "100mg")];
  assert.deepEqual(ids(matchMedications(stored, [{ name: "losartana ", dosage: "100mg" }, { name: "Losartana", dosage: "25mg" }])), ["2", "1"]);
});

test("novo, repetido e id desconhecido viram linha nova", () => {
  const stored = [row("1", "A")];
  assert.deepEqual(ids(matchMedications(stored, [{ id: "1", name: "A" }, { name: "A" }, { id: "9", name: "A" }])), ["1", null, null]);
});
