import test from "node:test";
import assert from "node:assert/strict";
import {
  emergencyForRegion,
  emergencyTelUrl,
  formatEmergencyList,
  normalizeRegion,
} from "./emergencyNumbers.ts";

test("Brasil: 190/192/193, primario 190", () => {
  const e = emergencyForRegion("BR");
  assert.deepEqual(e.numbers.map((n) => n.number), ["190", "192", "193"]);
  assert.equal(e.primary, "190");
  assert.equal(e.isFallback, false);
});

test("regiao em minusculas e com espacos e normalizada", () => {
  assert.equal(emergencyForRegion(" br ").primary, "190");
  assert.equal(normalizeRegion("pt"), "PT");
});

test("Europa: 112 (Portugal, Espanha, Alemanha, Italia)", () => {
  for (const r of ["PT", "ES", "DE", "IT", "NL", "SE", "NO", "CH"]) {
    assert.equal(emergencyForRegion(r).primary, "112", r);
    assert.equal(emergencyForRegion(r).isFallback, false, r);
  }
});

test("Franca: 112 + 15/17/18", () => {
  const e = emergencyForRegion("FR");
  assert.equal(e.primary, "112");
  assert.deepEqual(e.numbers.map((n) => n.number), ["112", "15", "17", "18"]);
});

test("Reino Unido: 999 e 112; Irlanda: 112 e 999", () => {
  assert.deepEqual(emergencyForRegion("GB").numbers.map((n) => n.number), ["999", "112"]);
  assert.equal(emergencyForRegion("GB").primary, "999");
  assert.equal(emergencyForRegion("IE").primary, "112");
});

test("America do Norte e latina: 911", () => {
  for (const r of ["US", "CA", "MX", "AR", "PR"]) {
    assert.equal(emergencyForRegion(r).primary, "911", r);
  }
});

test("outros paises certos", () => {
  assert.equal(emergencyForRegion("AU").primary, "000");
  assert.equal(emergencyForRegion("NZ").primary, "111");
  assert.equal(emergencyForRegion("CO").primary, "123");
  assert.equal(emergencyForRegion("CL").primary, "133");
  assert.equal(emergencyForRegion("JP").primary, "110");
});

test("pais desconhecido, vazio ou invalido cai em 112", () => {
  for (const r of ["ZZ", "AO", "", null, undefined, "BRA", "1"]) {
    const e = emergencyForRegion(r as string | null | undefined);
    assert.equal(e.primary, "112");
    assert.equal(e.isFallback, true);
    assert.equal(e.numbers.length, 1);
  }
});

test("toda entrada tem so digitos e o primario e o primeiro numero", () => {
  for (const r of ["BR", "FR", "GB", "US", "AU", "JP", "CL", "ZZ"]) {
    const e = emergencyForRegion(r);
    assert.equal(e.primary, e.numbers[0].number);
    for (const n of e.numbers) assert.match(n.number, /^[0-9]{2,3}$/);
  }
});

test("formatEmergencyList", () => {
  const label = (s: string) => ({ police: "Policia", samu: "SAMU", fire: "Bombeiros", general: "x" })[s as "police"];
  assert.equal(
    formatEmergencyList(emergencyForRegion("BR").numbers, label, "ou"),
    "190 (Policia), 192 (SAMU) ou 193 (Bombeiros)",
  );
  assert.equal(formatEmergencyList(emergencyForRegion("US").numbers, label, "ou"), "911");
  assert.equal(formatEmergencyList(emergencyForRegion("GB").numbers, label, "or"), "999 or 112");
  assert.equal(
    formatEmergencyList(emergencyForRegion("FR").numbers, label, "ou"),
    "112, 15 (SAMU), 17 (Policia) ou 18 (Bombeiros)",
  );
});

test("emergencyTelUrl", () => {
  assert.equal(emergencyTelUrl("190"), "tel:190");
  assert.equal(emergencyTelUrl("9 1 1"), "tel:911");
});
