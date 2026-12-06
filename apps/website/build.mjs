#!/usr/bin/env node
// Build do site institucional do WardYou — Node puro, sem dependencias.
//
//   node build.mjs                 -> gera dist/
//   API_BASE=https://api... SITE_URL=https://wardyou.com PLAY_STORE_STATUS=live node build.mjs
//
// Configuracao: site.config.json (um lugar so). Variaveis de ambiente sobrescrevem.
// Textos: locales/{pt,en,es,fr}.json. Paginas legais: markdown do repo (docs/legal).
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { markdownToHtml, renderInline, escapeHtml } from "./src/lib/markdown.mjs";
import { layout } from "./src/templates/layout.mjs";
import * as pages from "./src/templates/pages.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(ROOT, "..", "..");
const DIST = path.join(ROOT, "dist");
const SRC = path.join(ROOT, "src");

const warnings = [];
const warn = (msg) => {
  warnings.push(msg);
  console.warn(`\x1b[33mWARNING\x1b[0m ${msg}`);
};

// --- configuracao ------------------------------------------------------------
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "site.config.json"), "utf8"));
cfg.siteUrl = (process.env.SITE_URL || cfg.siteUrl).replace(/\/+$/, "");
cfg.apiBase = (process.env.API_BASE || cfg.apiBase).replace(/\/+$/, "");
cfg.playStore.url = process.env.PLAY_STORE_URL || cfg.playStore.url;
cfg.playStore.status = process.env.PLAY_STORE_STATUS || cfg.playStore.status;
cfg.contactEmail = process.env.CONTACT_EMAIL || cfg.contactEmail;
if (!["soon", "live"].includes(cfg.playStore.status)) throw new Error(`playStore.status invalido: ${cfg.playStore.status}`);
if (!/^https:\/\//.test(cfg.apiBase) && !/^http:\/\/localhost/.test(cfg.apiBase)) {
  throw new Error(`API_BASE precisa ser https (ou localhost): ${cfg.apiBase}`);
}
const apiOrigin = new URL(cfg.apiBase).origin;

// --- locales -----------------------------------------------------------------
const locales = {};
for (const l of cfg.languages) {
  locales[l] = JSON.parse(fs.readFileSync(path.join(ROOT, "locales", `${l}.json`), "utf8"));
}
checkLocaleKeys();

const PAGE_IDS = ["home", "features", "whoFor", "plans", "security", "contact", "privacy", "terms", "children", "deleteAccount"];
const LEGAL = { privacy: "privacy", terms: "terms", children: "children" };

/** Caminho publico de uma pagina numa lingua: "/" , "/recursos/", "/en/features/". */
function pagePath(id, lang) {
  const slug = locales[lang].slugs[id];
  if (slug === undefined) throw new Error(`slug ausente: ${lang}.slugs.${id}`);
  const prefix = lang === cfg.defaultLanguage ? "" : `/${lang}`;
  return `${prefix}/${slug ? `${slug}/` : ""}`;
}

// --- documentos legais (markdown) ---------------------------------------------
const legalDocs = {};
for (const [id, candidates] of Object.entries(cfg.legalSources)) {
  const found = candidates.find((rel) => fs.existsSync(path.join(REPO, rel)));
  if (!found) {
    warn(`nenhuma fonte encontrada para a pagina legal "${id}" (${candidates.join(", ")})`);
    continue;
  }
  if (found !== candidates[0]) warn(`pagina legal "${id}": usando FALLBACK ${found} (a fonte principal ${candidates[0]} nao existe)`);
  const src = fs.readFileSync(path.join(REPO, found), "utf8");
  const markers = (src.match(/\[(PREENCHER|CONDICIONADO)\b/g) || []).length;
  const draftWord = /rascunho/i.test(src.slice(0, 1200));
  if (markers > 0) {
    warn(`pagina legal "${id}" (${found}) contem ${markers} marcador(es) [PREENCHER]/[CONDICIONADO] — RASCUNHO, NAO PUBLICAR`);
  } else if (draftWord) {
    warn(`pagina legal "${id}" (${found}) se declara rascunho — NAO PUBLICAR sem revisao juridica`);
  }
  legalDocs[id] = { source: found, src, draft: markers > 0 || draftWord || found !== candidates[0] };
}

function renderLegal(id, lang) {
  const doc = legalDocs[id];
  if (!doc) return null;
  // Links entre documentos do repo -> paginas do site; outros .md do repo nao sao publicos.
  const rewriteLink = (href) => {
    const file = href.split("#")[0].split("/").pop().toLowerCase();
    const map = {
      "privacy.md": "privacy", "politica-de-privacidade.md": "privacy",
      "terms.md": "terms", "termos-de-uso.md": "terms",
      "aviso-crianca.md": "children",
    };
    if (map[file]) return pagePath(map[file], lang);
    if (/\.md$/i.test(file) || /^\.\.?\//.test(href)) return ""; // doc interno: so o texto
    return href;
  };
  let md = doc.src;
  let title = "";
  const h1 = /^\s*#\s+(.+)\s*$/m.exec(md);
  if (h1 && md.trimStart().startsWith("#")) {
    title = h1[1].trim();
    md = md.replace(h1[0], "");
  }
  const out = markdownToHtml(md, { rewriteLink });
  return { title: title || locales[lang].legal[`${id}Title`], html: out.html, headings: out.headings, draft: doc.draft };
}

// --- contexto por pagina -------------------------------------------------------
function makeCtx(lang, pageId) {
  const t = locales[lang];
  const ctx = {
    lang, t, cfg, locales, pageId,
    uid: pageId ?? "x",
    assetVersion,
    url: (id, l = lang) => pagePath(id, l),
    absUrl: (id, l = lang) => cfg.siteUrl + pagePath(id, l),
    fill: (s) => String(s).replaceAll("{email}", cfg.contactEmail).replaceAll("{days}", String(cfg.accountDeletionDays)),
    // Texto rico do locale: **negrito**, [link](page:features#ancora), {email} vira mailto.
    md: (s) =>
      renderInline(
        String(s)
          .replaceAll("{email}", `[${cfg.contactEmail}](mailto:${cfg.contactEmail})`)
          .replaceAll("{days}", String(cfg.accountDeletionDays)),
        (href) => {
          const m = /^page:([A-Za-z]+)(#.*)?$/.exec(href);
          return m ? pagePath(m[1], lang) + (m[2] ?? "") : href;
        },
      ),
  };
  return ctx;
}

// --- utilitarios de saida -------------------------------------------------------
function write(rel, content) {
  const file = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
function copyDir(from, to) {
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true });
  for (const ent of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, ent.name);
    const b = path.join(to, ent.name);
    if (ent.isDirectory()) copyDir(a, b);
    else fs.copyFileSync(a, b);
  }
}
function minifyHtml(html) {
  // Conservador: so tira indentacao e linhas vazias fora de <pre>/<textarea>.
  const keep = [];
  html = html.replace(/<(pre|textarea)\b[\s\S]*?<\/\1>/g, (m) => {
    keep.push(m);
    return `\u0000${keep.length - 1}\u0000`;
  });
  html = html.replace(/\n\s+/g, "\n").replace(/\n{2,}/g, "\n");
  return html.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i]);
}

// --- build ----------------------------------------------------------------------
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

const cssBuf = fs.readFileSync(path.join(SRC, "assets/css/site.css"));
const jsBuf = fs.readFileSync(path.join(SRC, "assets/js/site.js"));
const assetVersion = createHash("sha1").update(cssBuf).update(jsBuf).digest("hex").slice(0, 10);

copyDir(path.join(SRC, "assets"), path.join(DIST, "assets"));
fs.copyFileSync(path.join(SRC, "assets/img/favicon.ico"), path.join(DIST, "favicon.ico"));
fs.copyFileSync(path.join(SRC, "assets/img/apple-touch-icon.png"), path.join(DIST, "apple-touch-icon.png"));

const sitemapEntries = [];
let pageCount = 0;

for (const lang of cfg.languages) {
  const t = locales[lang];
  for (const id of PAGE_IDS) {
    const ctx = makeCtx(lang, id);
    let title, description, body;
    let noindex = false;
    if (LEGAL[id]) {
      const doc = renderLegal(id, lang);
      if (!doc) continue;
      title = t.legal[`${id}Title`];
      description = t.legal[`${id}Description`];
      body = pages.legal(ctx, doc);
      noindex = doc.draft; // rascunho juridico nao vai para buscador nem sitemap
    } else {
      const meta = t[id];
      title = meta.title;
      description = meta.description;
      body = pages[id](ctx);
    }
    const html = layout(ctx, { title, description, body, pageId: id, noindex });
    write(path.join(pagePath(id, lang), "index.html"), minifyHtml(html));
    pageCount++;
    if (lang === cfg.defaultLanguage && !noindex) sitemapEntries.push(id);
  }
}

// 404 (unico, multilingue) e /join (fallback do link de convite)
{
  const all = cfg.languages.map((l) => ({ t: locales[l], lang: l, homeUrl: pagePath("home", l) }));
  const ctx = makeCtx(cfg.defaultLanguage, null);
  const t = locales[cfg.defaultLanguage];
  write("404.html", minifyHtml(layout(ctx, { title: t.notFound.title, description: t.notFound.body, body: pages.notFound(ctx, all), pageId: null, noindex: true })));
  write("join/index.html", minifyHtml(layout(ctx, { title: t.join.title, description: t.join.body, body: pages.join(ctx, all), pageId: null, noindex: true })));
  pageCount += 2;
}

// sitemap.xml com alternates hreflang
{
  const urls = sitemapEntries
    .filter((id) => !(LEGAL[id] && !legalDocs[id]))
    .map((id) => {
      const alts = cfg.languages
        .map((l) => `    <xhtml:link rel="alternate" hreflang="${locales[l].meta.htmlLang}" href="${escapeHtml(cfg.siteUrl + pagePath(id, l))}"/>`)
        .concat(`    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeHtml(cfg.siteUrl + pagePath(id, cfg.defaultLanguage))}"/>`)
        .join("\n");
      return cfg.languages
        .map((l) => `  <url>\n    <loc>${escapeHtml(cfg.siteUrl + pagePath(id, l))}</loc>\n${alts}\n  </url>`)
        .join("\n");
    })
    .join("\n");
  write(
    "sitemap.xml",
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`,
  );
}

write("robots.txt", `User-agent: *\nAllow: /\nDisallow: /join/\n\nSitemap: ${cfg.siteUrl}/sitemap.xml\n`);

write(
  "site.webmanifest",
  JSON.stringify(
    {
      name: "WardYou",
      short_name: "WardYou",
      icons: [
        { src: "/assets/img/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/assets/img/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
      theme_color: "#0B1F33",
      background_color: "#F4F7F8",
      display: "browser",
    },
    null,
    2,
  ),
);

// .well-known: App Links (Android), Universal Links (iOS) e security.txt
{
  const wk = path.join(REPO, cfg.deepLinksDir);
  for (const f of ["assetlinks.json", "apple-app-site-association"]) {
    const src = path.join(wk, f);
    if (!fs.existsSync(src)) {
      warn(`deep link: ${cfg.deepLinksDir}/${f} nao encontrado`);
      continue;
    }
    const raw = fs.readFileSync(src, "utf8");
    JSON.parse(raw); // tem que ser JSON valido, senao o Android/iOS ignoram em silencio
    write(`.well-known/${f}`, raw);
    if (f === "apple-app-site-association" && raw.includes("TEAMID")) {
      warn("apple-app-site-association ainda tem o placeholder TEAMID (iOS nao existe ainda — ok por enquanto)");
    }
  }
  const expires = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString().replace(/\.\d+Z$/, "Z");
  write(
    ".well-known/security.txt",
    `Contact: mailto:${cfg.contactEmail}\nExpires: ${expires}\nPreferred-Languages: pt, en\nCanonical: ${cfg.siteUrl}/.well-known/security.txt\nPolicy: ${cfg.siteUrl}${pagePath("security", "pt")}\n`,
  );
}

// staticwebapp.config.json (Azure Static Web Apps): rotas, 404, headers de seguranca
{
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${apiOrigin}`,
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "manifest-src 'self'",
    "upgrade-insecure-requests",
  ].join("; ");
  const swa = {
    trailingSlash: "auto",
    routes: [
      { route: "/.well-known/apple-app-site-association", headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" } },
      { route: "/.well-known/assetlinks.json", headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" } },
      { route: "/.well-known/security.txt", headers: { "Content-Type": "text/plain; charset=utf-8" } },
      { route: "/join/*", rewrite: "/join/index.html" },
      { route: "/assets/css/*", headers: { "Cache-Control": "public, max-age=31536000, immutable" } },
      { route: "/assets/js/*", headers: { "Cache-Control": "public, max-age=31536000, immutable" } },
      { route: "/assets/fonts/*", headers: { "Cache-Control": "public, max-age=2592000" } },
      { route: "/assets/img/*", headers: { "Cache-Control": "public, max-age=604800" } },
    ],
    responseOverrides: {
      404: { rewrite: "/404.html", statusCode: 404 },
    },
    globalHeaders: {
      "Content-Security-Policy": csp,
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
      "Permissions-Policy": "geolocation=(), camera=(), microphone=(), payment=(), usb=(), interest-cohort=()",
      "Cross-Origin-Opener-Policy": "same-origin",
    },
    mimeTypes: {
      ".json": "application/json",
      ".webmanifest": "application/manifest+json",
      ".ttf": "font/ttf",
      ".txt": "text/plain; charset=utf-8",
      ".xml": "application/xml; charset=utf-8",
    },
  };
  write("staticwebapp.config.json", JSON.stringify(swa, null, 2) + "\n");
}

console.log(`\nBuild ok: ${pageCount} paginas em ${path.relative(process.cwd(), DIST) || DIST}`);
console.log(`  SITE_URL=${cfg.siteUrl}`);
console.log(`  API_BASE=${cfg.apiBase}`);
console.log(`  Google Play: ${cfg.playStore.status} (${cfg.playStore.url})`);
if (warnings.length) console.warn(`\n\x1b[33m${warnings.length} WARNING(s)\x1b[0m — revise antes de publicar.`);

// -------------------------------------------------------------------------------
// Toda chave do pt tem que existir nas outras linguas (e vice-versa), com o mesmo
// tamanho de lista. Falha o build: pagina com texto faltando nao vai para o ar.
function checkLocaleKeys() {
  const shape = (o, p = "") =>
    Array.isArray(o)
      ? [`${p}[len=${o.length}]`, ...o.flatMap((v, i) => (typeof v === "object" ? shape(v, `${p}[${i}]`) : []))]
      : typeof o === "object" && o !== null
        ? Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? shape(v, p ? `${p}.${k}` : k) : [p ? `${p}.${k}` : k]))
        : [];
  const base = new Set(shape(locales[cfg.defaultLanguage]));
  const errors = [];
  for (const l of cfg.languages) {
    if (l === cfg.defaultLanguage) continue;
    const other = new Set(shape(locales[l]));
    for (const k of base) if (!other.has(k)) errors.push(`${l}: falta ${k}`);
    for (const k of other) if (!base.has(k)) errors.push(`${l}: sobra ${k}`);
  }
  if (errors.length) {
    console.error(errors.slice(0, 40).join("\n"));
    throw new Error(`locales divergentes (${errors.length} diferenca(s))`);
  }
}
