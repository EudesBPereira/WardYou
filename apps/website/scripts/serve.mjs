#!/usr/bin/env node
// Servidor estatico de desenvolvimento para dist/ — Node puro.
// Imita o Azure Static Web Apps no que importa para testar local:
// /pasta/ -> index.html, /pasta -> redirect /pasta/, 404.html com status 404,
// rewrites e headers (CSP etc.) lidos do proprio dist/staticwebapp.config.json.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const PORT = Number(process.env.PORT || 8080);
// Relido a cada request: um rebuild (ex.: outro API_BASE na CSP) vale sem reiniciar.
const loadSwa = () => JSON.parse(fs.readFileSync(path.join(ROOT, "staticwebapp.config.json"), "utf8"));

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

const matchRoute = (pattern, p) =>
  pattern.endsWith("/*") ? p.startsWith(pattern.slice(0, -1)) : p === pattern;

function send(res, status, file, extraHeaders = {}, swa = loadSwa()) {
  const ext = path.extname(file);
  const headers = { ...swa.globalHeaders, "Content-Type": TYPES[ext] || "application/octet-stream", ...extraHeaders };
  delete headers["Strict-Transport-Security"]; // localhost e http
  res.writeHead(status, headers);
  fs.createReadStream(file).pipe(res);
}

http
  .createServer((req, res) => {
    let p, search;
    try {
      const u = new URL(req.url, "http://x");
      p = decodeURIComponent(u.pathname);
      search = u.search;
    } catch {
      res.writeHead(400).end();
      return;
    }
    const swa = loadSwa();
    let headers = {};
    for (const r of swa.routes || []) {
      if (!matchRoute(r.route, p)) continue;
      if (r.headers) headers = { ...headers, ...r.headers };
      if (r.rewrite && p !== r.rewrite) p = r.rewrite;
    }
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT)) {
      res.writeHead(403).end();
      return;
    }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      if (!p.endsWith("/")) {
        res.writeHead(301, { Location: p + "/" + search }).end();
        return;
      }
      const idx = path.join(file, "index.html");
      if (fs.existsSync(idx)) return send(res, 200, idx, headers);
    } else if (fs.existsSync(file)) {
      return send(res, 200, file, headers);
    }
    send(res, 404, path.join(ROOT, "404.html"));
  })
  .listen(PORT, () => console.log(`WardYou site em http://localhost:${PORT}  (dist: ${ROOT})`));
