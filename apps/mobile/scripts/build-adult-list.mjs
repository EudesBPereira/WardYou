#!/usr/bin/env node
// Gera o asset do filtro "Bloquear conteudo adulto" a partir de uma lista de
// dominios (um por linha, "#" = comentario). Fonte usada: The Block List Project,
// porn-nl.txt (https://github.com/blocklistproject/Lists -- Unlicense/MIT).
//
//   node --experimental-strip-types apps/mobile/scripts/build-adult-list.mjs <lista.txt>
//
// Formato do asset (lido por AppBlockAdultFilter.kt):
//   "WYA1" | u32 BE quantidade | LEB128 dos deltas das impressoes ordenadas
// Impressao = adultHostHash() de src/features/parental/websiteBlocking.ts
// (FNV-1a 64, 40 bits de cima). O hash vem DAQUELE arquivo de proposito: o
// gerador e a especificacao testada nao podem divergir.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { adultHostHash, normalizeListDomain } from "../src/features/parental/websiteBlocking.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "..", "modules", "app-block", "android", "src", "main", "assets", "wardyou_adult_domains.bin");
const META = path.join(here, "..", "modules", "app-block", "android", "src", "main", "assets", "wardyou_adult_domains.json");

const src = process.argv[2];
if (!src) {
  console.error("uso: build-adult-list.mjs <lista.txt>");
  process.exit(1);
}
const text = fs.readFileSync(src, "utf8");
const lastModified = /# Last modified: (.+)/.exec(text)?.[1]?.trim() ?? null;

const set = new Set();
for (const line of text.split(/\r?\n/)) {
  const d = normalizeListDomain(line);
  if (d) set.add(adultHostHash(d));
}
const hashes = [...set].sort((a, b) => a - b);

const bytes = [];
const push32 = (n) => bytes.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
bytes.push(0x57, 0x59, 0x41, 0x31); // "WYA1"
push32(hashes.length);
let prev = 0;
for (const h of hashes) {
  let delta = h - prev; // < 2^40: exato em number
  prev = h;
  do {
    let b = delta % 128;
    delta = Math.floor(delta / 128);
    if (delta > 0) b |= 128;
    bytes.push(b);
  } while (delta > 0);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.from(bytes));
fs.writeFileSync(
  META,
  JSON.stringify(
    {
      source: "The Block List Project - porn-nl.txt (https://github.com/blocklistproject/Lists)",
      license: "Unlicense (public domain); list header also states MIT",
      sourceLastModified: lastModified,
      generatedAt: new Date().toISOString(),
      fingerprints: hashes.length,
      format: "WYA1 | u32 BE count | LEB128 deltas of sorted 40-bit FNV-1a-64 fingerprints",
    },
    null,
    2,
  ) + "\n",
);
console.log(`ok: ${hashes.length} impressoes, ${(bytes.length / 1024 / 1024).toFixed(2)} MB -> ${OUT}`);
