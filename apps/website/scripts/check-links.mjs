#!/usr/bin/env node
// Checador do HTML gerado em dist/ — Node puro.
// - links internos (href/src) apontam para arquivo existente;
// - ancoras (#id) existem na pagina de destino;
// - hreflang/canonical/og:url do proprio site apontam para paginas existentes;
// - sanidade de acessibilidade: <html lang>, exatamente um <h1>, <img> com alt, ids unicos,
//   todo <input>/<select>/<textarea> visivel tem <label for>.
// Sai com codigo 1 se houver erro.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const cfg = JSON.parse(fs.readFileSync(path.resolve(DIST, "..", "site.config.json"), "utf8"));
const SITE = (process.env.SITE_URL || cfg.siteUrl).replace(/\/+$/, "");

const htmlFiles = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".html")) htmlFiles.push(p);
  }
})(DIST);

const errors = [];
const idsCache = new Map();
const err = (file, msg) => errors.push(`${path.relative(DIST, file)}: ${msg}`);

function idsOf(file) {
  if (!idsCache.has(file)) {
    const html = fs.readFileSync(file, "utf8");
    idsCache.set(file, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
  }
  return idsCache.get(file);
}

function resolveTarget(urlPath) {
  const clean = decodeURIComponent(urlPath.split("?")[0]);
  const p = path.join(DIST, clean);
  if (!p.startsWith(DIST)) return null;
  if (clean.endsWith("/")) return fs.existsSync(path.join(p, "index.html")) ? path.join(p, "index.html") : null;
  if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  if (fs.existsSync(path.join(p, "index.html"))) return path.join(p, "index.html");
  return null;
}

let checkedLinks = 0;
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, "utf8");
  const pageUrl = "/" + path.relative(DIST, file).split(path.sep).join("/").replace(/index\.html$/, "");

  if (!/<html lang="[a-z]{2}(-[A-Z]{2})?"/.test(html)) err(file, "<html> sem lang valido");
  const h1s = (html.match(/<h1[\s>]/g) || []).length;
  const isJoin = pageUrl.startsWith("/join");
  if (!isJoin && h1s !== 1) err(file, `esperado 1 <h1>, achou ${h1s}`);
  for (const m of html.matchAll(/<img\b[^>]*>/g)) if (!/\salt="/.test(m[0])) err(file, `img sem alt: ${m[0].slice(0, 80)}`);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dup.length) err(file, `ids duplicados: ${[...new Set(dup)].join(", ")}`);
  for (const m of html.matchAll(/<(input|select|textarea)\b[^>]*\sid="([^"]+)"[^>]*>/g)) {
    if (/type="hidden"/.test(m[0])) continue;
    if (!html.includes(`for="${m[2]}"`)) err(file, `campo sem <label for>: #${m[2]}`);
  }

  const refs = [
    ...[...html.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1]),
    ...[...html.matchAll(/<meta property="og:url" content="([^"]+)"/g)].map((m) => m[1]),
  ];
  for (let ref of refs) {
    ref = ref.replace(/&amp;/g, "&");
    if (/^(mailto:|tel:|wardyou:|data:)/.test(ref)) continue;
    if (ref.startsWith(SITE)) ref = ref.slice(SITE.length) || "/";
    else if (/^https?:\/\//.test(ref)) continue; // externo: nao verificado offline
    checkedLinks++;
    const [p, hash] = ref.split("#");
    const target = p === "" ? file : resolveTarget(p.startsWith("/") ? p : path.posix.join(pageUrl, p));
    if (!target) {
      err(file, `link quebrado: ${ref}`);
      continue;
    }
    if (hash && target.endsWith(".html") && !idsOf(target).has(hash)) err(file, `ancora inexistente: ${ref}`);
  }
}

// arquivos que o deploy precisa ter
for (const f of ["404.html", "robots.txt", "sitemap.xml", "staticwebapp.config.json", ".well-known/assetlinks.json", ".well-known/apple-app-site-association", "favicon.ico"]) {
  if (!fs.existsSync(path.join(DIST, f))) errors.push(`faltando: ${f}`);
}
// sitemap so lista paginas existentes
for (const m of fs.readFileSync(path.join(DIST, "sitemap.xml"), "utf8").matchAll(/(?:<loc>|href=")([^<"]+)/g)) {
  const u = m[1].replace(SITE, "") || "/";
  if (!resolveTarget(u)) errors.push(`sitemap.xml aponta para pagina inexistente: ${m[1]}`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\n${errors.length} problema(s) em ${htmlFiles.length} paginas.`);
  process.exit(1);
}
console.log(`OK: ${htmlFiles.length} paginas, ${checkedLinks} links internos verificados, nenhum problema.`);
