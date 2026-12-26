import { test } from "node:test";
import assert from "node:assert/strict";
import { onePerPerson } from "./onePerPerson.ts";

const row = (id: string, userId: string | null, canViewLocation = false) => ({ id, userId, canViewLocation });
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

test("someone in two of my families shows up once, in the original order", () => {
  assert.deepEqual(ids(onePerPerson([row("1", "me"), row("2", "kid"), row("3", "me"), row("4", "kid")])), ["1", "2"]);
});

test("the row allowed to show the location wins", () => {
  assert.deepEqual(ids(onePerPerson([row("1", "kid"), row("2", "gran"), row("3", "kid", true)])), ["3", "2"]);
});

test("members without an account are never merged", () => {
  assert.deepEqual(ids(onePerPerson([row("1", null), row("2", null)])), ["1", "2"]);
});
