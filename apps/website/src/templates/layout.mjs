// Layout comum: <head> com SEO/hreflang/Open Graph, cabecalho, rodape.
import { escapeHtml as h } from "../lib/markdown.mjs";
import { icon } from "./svg.mjs";

const NAV = ["features", "whoFor", "plans", "security", "contact"];

/**
 * @param {object} ctx  contexto da pagina (ver build.mjs: makeCtx)
 * @param {{ title: string, description: string, body: string, noindex?: boolean, pageId: string|null }} page
 */
export function layout(ctx, page) {
  const { t, lang, cfg } = ctx;
  const canonical = page.pageId ? ctx.absUrl(page.pageId, lang) : null;
  const alternates = page.pageId && !page.noindex
    ? cfg.languages
        .map((l) => `<link rel="alternate" hreflang="${h(ctx.locales[l].meta.htmlLang)}" href="${h(ctx.absUrl(page.pageId, l))}">`)
        .join("\n  ") +
      `\n  <link rel="alternate" hreflang="x-default" href="${h(ctx.absUrl(page.pageId, cfg.defaultLanguage))}">`
    : "";
  const ogImage = `${cfg.siteUrl}/assets/img/og-${lang}.png`;
  const ogAlternates = cfg.languages
    .filter((l) => l !== lang)
    .map((l) => `<meta property="og:locale:alternate" content="${h(ctx.locales[l].meta.ogLocale)}">`)
    .join("\n  ");

  return `<!doctype html>
<html lang="${h(t.meta.htmlLang)}" class="no-js">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${h(page.title)}</title>
  <meta name="description" content="${h(page.description)}">
  ${page.noindex ? '<meta name="robots" content="noindex">' : ""}
  ${canonical && !page.noindex ? `<link rel="canonical" href="${h(canonical)}">` : ""}
  ${alternates}
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="WardYou">
  <meta property="og:title" content="${h(page.title)}">
  <meta property="og:description" content="${h(page.description)}">
  ${canonical ? `<meta property="og:url" content="${h(canonical)}">` : ""}
  <meta property="og:image" content="${h(ogImage)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="WardYou">
  <meta property="og:locale" content="${h(t.meta.ogLocale)}">
  ${ogAlternates}
  <meta name="twitter:card" content="summary_large_image">
  <meta name="theme-color" content="#0B1F33">
  <link rel="icon" href="/favicon.ico" sizes="32x32">
  <link rel="icon" href="/assets/img/favicon-32.png" type="image/png">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="preload" href="/assets/fonts/Sora_700Bold.ttf" as="font" type="font/ttf" crossorigin>
  <link rel="stylesheet" href="/assets/css/site.css?v=${ctx.assetVersion}">
  <script src="/assets/js/site.js?v=${ctx.assetVersion}" defer></script>
</head>
<body>
  <a class="skip-link" href="#main">${h(t.common.skip)}</a>
  ${header(ctx, page.pageId)}
  <main id="main" tabindex="-1">
${page.body}
  </main>
  ${footer(ctx)}
</body>
</html>
`;
}

function header(ctx, current) {
  const { t, lang } = ctx;
  const links = NAV.map((id) => {
    const cur = id === current ? ' aria-current="page"' : "";
    return `<li><a href="${h(ctx.url(id))}"${cur}>${h(t.nav[id])}</a></li>`;
  }).join("");
  return `<header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="${h(ctx.url("home"))}" aria-label="${h(t.common.homeLink)}">
        <img src="/assets/img/mark-64.png" width="32" height="32" alt="">
        <span class="brand-name">WardYou</span>
      </a>
      <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="site-nav" data-label-open="${h(t.common.menu)}" data-label-close="${h(t.common.closeMenu)}">
        ${icon("menu")}<span class="nav-toggle-label">${h(t.common.menu)}</span>
      </button>
      <nav id="site-nav" class="site-nav" aria-label="${h(t.common.mainNav)}">
        <ul class="nav-list">${links}</ul>
        <div class="nav-extra">
          ${langSwitch(ctx, current)}
          <a class="btn btn-primary btn-sm" href="${h(ctx.url("home"))}#baixar">${h(t.nav.download)}</a>
        </div>
      </nav>
    </div>
  </header>`;
}

export function langSwitch(ctx, current) {
  const { t, cfg, lang } = ctx;
  const target = current ?? "home";
  const items = cfg.languages
    .map((l) => {
      const m = ctx.locales[l].meta;
      const cur = l === lang ? ' aria-current="true"' : "";
      return `<li><a href="${h(ctx.url(target, l))}" hreflang="${h(m.htmlLang)}" lang="${h(m.htmlLang)}"${cur}>${h(m.name)}</a></li>`;
    })
    .join("");
  return `<details class="lang-switch">
          <summary>${icon("globe")}<span class="visually-hidden">${h(t.common.language)}: </span><span>${h(t.meta.short)}</span></summary>
          <ul>${items}</ul>
        </details>`;
}

function footer(ctx) {
  const { t, cfg } = ctx;
  const year = new Date().getFullYear();
  const c = cfg.company ?? {};
  const companyLine = [c.legalName, c.cnpj ? `CNPJ ${c.cnpj}` : "", c.address].filter(Boolean).map(h).join(" · ");
  const link = (id, label) => `<li><a href="${h(ctx.url(id))}">${h(label)}</a></li>`;
  return `<footer class="site-footer">
    <div class="container footer-grid">
      <div class="footer-brand">
        <a class="brand brand-light" href="${h(ctx.url("home"))}" aria-label="${h(t.common.homeLink)}">
          <span class="brand-tile"><img src="/assets/img/mark-64.png" width="28" height="28" alt=""></span>
          <span class="brand-name">WardYou</span>
        </a>
        <p>${h(t.footer.tagline)}</p>
        <p class="footer-note">${h(t.footer.noCookies)}</p>
      </div>
      <nav aria-label="${h(t.common.footerNav)}" class="footer-cols">
        <div>
          <h2 class="footer-title">${h(t.footer.product)}</h2>
          <ul>${link("features", t.nav.features)}${link("whoFor", t.nav.whoFor)}${link("plans", t.nav.plans)}</ul>
        </div>
        <div>
          <h2 class="footer-title">${h(t.footer.help)}</h2>
          <ul>${link("contact", t.nav.contact)}${link("security", t.nav.security)}${link("deleteAccount", t.footer.deleteAccount)}</ul>
        </div>
        <div>
          <h2 class="footer-title">${h(t.footer.legal)}</h2>
          <ul>${link("privacy", t.footer.privacy)}${link("terms", t.footer.terms)}${link("children", t.footer.children)}</ul>
        </div>
      </nav>
    </div>
    <div class="container footer-bottom">
      <p>© ${year} WardYou. ${h(t.footer.rights)}${companyLine ? ` ${companyLine}` : ""}</p>
      <p><a href="mailto:${h(cfg.contactEmail)}">${h(cfg.contactEmail)}</a></p>
      ${langSwitch(ctx, ctx.pageId)}
    </div>
  </footer>`;
}

/** Selo da Google Play. Em modo "soon" nao e link (o app ainda nao esta publicado). */
export function storeBadge(ctx, extraClass = "") {
  const { t, cfg } = ctx;
  const live = cfg.playStore.status === "live";
  const inner = `${icon("play", "icon store-icon")}<span class="store-text"><span class="store-top">${h(live ? t.common.storeLiveTop : t.common.storeSoonTop)}</span><span class="store-name">${h(t.common.storeName)}</span></span>`;
  if (live) {
    return `<a class="store-badge ${extraClass}" href="${h(cfg.playStore.url)}" rel="noopener" aria-label="${h(t.common.storeLiveLabel)}">${inner}</a>`;
  }
  return `<span class="store-badge is-soon ${extraClass}" role="note" aria-label="${h(t.common.storeSoonLabel)}">${inner}</span>`;
}
