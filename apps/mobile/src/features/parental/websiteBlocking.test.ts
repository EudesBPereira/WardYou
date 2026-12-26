import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adultHostHash,
  extractHost,
  hostHasAdultKeyword,
  hostLookupKeys,
  isAdultSearch,
  isHostBlocked,
  normalizeListDomain,
} from "./websiteBlocking.ts";

// --- extractHost ---------------------------------------------------------

test("extractHost: bare host", () => {
  assert.equal(extractHost("g1.com.br"), "g1.com.br");
});

test("extractHost: full https URL with path", () => {
  assert.equal(extractHost("https://www.g1.com.br/politica/noticia.html"), "www.g1.com.br");
});

test("extractHost: http URL with query string", () => {
  assert.equal(extractHost("http://g1.com.br/busca?q=teste"), "g1.com.br");
});

test("extractHost: strips port", () => {
  assert.equal(extractHost("g1.com.br:8080/path"), "g1.com.br");
});

test("extractHost: strips userinfo", () => {
  assert.equal(extractHost("user:pass@g1.com.br"), "g1.com.br");
});

test("extractHost: a typed search query with no dot is not a host", () => {
  assert.equal(extractHost("melhores memes 2026"), null);
});

test("extractHost: empty/placeholder bar", () => {
  assert.equal(extractHost(""), null);
  assert.equal(extractHost(null), null);
  assert.equal(extractHost(undefined), null);
});

test("extractHost: a single word with a dot but a space is still a search, not a URL", () => {
  assert.equal(extractHost("g1.com.br notícias"), null);
});

test("extractHost: uppercase input is normalized", () => {
  assert.equal(extractHost("HTTPS://WWW.G1.COM.BR"), "www.g1.com.br");
});

// --- isHostBlocked ---------------------------------------------------------

test("isHostBlocked: exact match", () => {
  assert.equal(isHostBlocked("g1.com.br", ["g1.com.br"]), true);
});

test("isHostBlocked: www. subdomain matches the bare domain", () => {
  assert.equal(isHostBlocked("www.g1.com.br", ["g1.com.br"]), true);
});

test("isHostBlocked: an arbitrary subdomain matches", () => {
  assert.equal(isHostBlocked("m.g1.com.br", ["g1.com.br"]), true);
});

test("isHostBlocked: a deeper subdomain matches", () => {
  assert.equal(isHostBlocked("noticias.esportes.g1.com.br", ["g1.com.br"]), true);
});

test("isHostBlocked: a domain that merely CONTAINS the string does NOT match", () => {
  assert.equal(isHostBlocked("naog1.com.br", ["g1.com.br"]), false);
});

test("isHostBlocked: an unrelated domain does not match", () => {
  assert.equal(isHostBlocked("uol.com.br", ["g1.com.br"]), false);
});

test("isHostBlocked: the blocked domain itself stored with a www. prefix still matches bare host", () => {
  assert.equal(isHostBlocked("g1.com.br", ["www.g1.com.br"]), true);
});

test("isHostBlocked: case-insensitive", () => {
  assert.equal(isHostBlocked("WWW.G1.COM.BR", ["g1.com.br"]), true);
});

test("isHostBlocked: empty blocklist never matches", () => {
  assert.equal(isHostBlocked("g1.com.br", []), false);
});

test("isHostBlocked: empty host never matches", () => {
  assert.equal(isHostBlocked("", ["g1.com.br"]), false);
});

test("isHostBlocked: a longer domain that ends with the blocked one but not on a label boundary does not match", () => {
  // "outrog1.com.br" ends with "g1.com.br" as a raw substring, but the char
  // right before it is "o", not a "." — must not match.
  assert.equal(isHostBlocked("outrog1.com.br", ["g1.com.br"]), false);
});

// --- regressions found in the 2026-12-20 review of the site-block misses ----

test("extractHost: '@' no path/query NAO e userinfo (medium.com/@fulano)", () => {
  // Bug: the userinfo strip ran before the path cut, so everything before the
  // '@' was discarded and the leftover ("fulano") had no dot -> null -> a
  // blocked site was never matched.
  assert.equal(extractHost("https://medium.com/@fulano"), "medium.com");
  assert.equal(extractHost("medium.com/@fulano/post"), "medium.com");
  assert.equal(extractHost("site.com/busca?email=a@b.com"), "site.com");
  assert.equal(extractHost("site.com#@x.y"), "site.com");
});

test("extractHost: userinfo de verdade continua sendo removido", () => {
  assert.equal(extractHost("https://user:pass@g1.com.br/x"), "g1.com.br");
  assert.equal(extractHost("user@g1.com.br"), "g1.com.br");
});

test("extractHost: ponto final do FQDN", () => {
  assert.equal(extractHost("g1.com.br."), "g1.com.br");
  assert.equal(extractHost("https://g1.com.br./x"), "g1.com.br");
});

test("extractHost: texto da barra do Chrome (host puro, sem esquema)", () => {
  assert.equal(extractHost("example.com"), "example.com");
  assert.equal(extractHost("m.youtube.com/watch?v=abc"), "m.youtube.com");
});

test("extractHost: placeholder da barra nao e host", () => {
  assert.equal(extractHost("Pesquisar ou digitar URL"), null);
  assert.equal(extractHost("Search or type web address"), null);
  assert.equal(extractHost("localhost"), null);
});

test("extractHost: espaco nao-quebravel tambem e busca", () => {
  assert.equal(extractHost("g1.com.br noticias"), null);
});

test("isHostBlocked: entrada guardada como URL completa ainda casa", () => {
  assert.equal(isHostBlocked("g1.com.br", ["https://www.g1.com.br/"]), true);
  assert.equal(isHostBlocked("m.g1.com.br", ["http://g1.com.br/politica"]), true);
});

test("isHostBlocked: www. + subdominio + caixa, ponta a ponta com extractHost", () => {
  const host = extractHost("HTTPS://WWW.Example.COM/medium/@x")!;
  assert.equal(isHostBlocked(host, ["example.com"]), true);
  assert.equal(isHostBlocked("notexample.com", ["example.com"]), false);
});

// --- filtro de conteudo adulto --------------------------------------------

test("adultHostHash: vetores fixos (o Kotlin confere os mesmos no autoteste)", () => {
  assert.equal(adultHostHash("pornhub.com"), 770578754079);
  assert.equal(adultHostHash("example.com"), 375411598158);
  assert.equal(adultHostHash("xvideos.com"), 200739464425);
  assert.equal(adultHostHash("g1.globo.com"), 227433090647);
});

test("hostLookupKeys: host e dominios-pai, sem www", () => {
  assert.deepEqual(hostLookupKeys("www.m.site.com.br"), ["m.site.com.br", "site.com.br", "com.br"]);
  assert.deepEqual(hostLookupKeys("site.com"), ["site.com"]);
  assert.deepEqual(hostLookupKeys("localhost"), []);
});

test("normalizeListDomain: comentarios e lixo fora", () => {
  assert.equal(normalizeListDomain("# Title: x"), null);
  assert.equal(normalizeListDomain(" WWW.Example.COM. "), "example.com");
  assert.equal(normalizeListDomain("semponto"), null);
});

test("hostHasAdultKeyword: pega palavras inequivocas, nao 'sex' dentro de essex", () => {
  assert.equal(hostHasAdultKeyword("novo-porn-site.net"), true);
  assert.equal(hostHasAdultKeyword("xxxvideos.biz"), true);
  assert.equal(hostHasAdultKeyword("essex.ac.uk"), false);
  assert.equal(hostHasAdultKeyword("sussexbus.co.uk"), false);
  assert.equal(hostHasAdultKeyword("g1.globo.com"), false);
});

test("isAdultSearch: busca digitada e pagina de resultado", () => {
  assert.equal(isAdultSearch("videos porno"), true);
  assert.equal(isAdultSearch("pornô"), true);
  assert.equal(isAdultSearch("https://www.google.com/search?q=videos+porno&oq=x"), true);
  assert.equal(isAdultSearch("google.com/search?q=videos%20porn%C3%B4"), true);
  assert.equal(isAdultSearch("bing.com/search?q=XXX"), true);
  assert.equal(isAdultSearch("hentai"), true);
});

test("isAdultSearch: escola e uso normal passam", () => {
  assert.equal(isAdultSearch("sexo dos animais"), false);
  assert.equal(isAdultSearch("reproducao humana trabalho escolar"), false);
  assert.equal(isAdultSearch("https://www.google.com/search?q=essex+england"), false);
  assert.equal(isAdultSearch("youtube.com/watch?v=dQw4w9WgXcQ"), false);
  assert.equal(isAdultSearch("g1.globo.com/economia/"), false);
  assert.equal(isAdultSearch("example.com"), false);
  assert.equal(isAdultSearch(""), false);
  assert.equal(isAdultSearch(null), false);
});

test("busca adulta em outros alfabetos e idiomas; palavras inocentes parecidas passam", () => {
  for (const q of ["порно видео", "ポルノ", "色情", "google.com/search?q=%d0%bf%d0%be%d1%80%d0%bd%d0%be", "videos follando", "onlyfans leak"]) {
    assert.equal(isAdultSearch(q), true, q);
  }
  for (const q of ["портной рядом", "英語 辞書", "100% de desconto", "mamadeira de bebê", "الأنجلوسكسونية"]) {
    assert.equal(isAdultSearch(q), false, q);
  }
});
