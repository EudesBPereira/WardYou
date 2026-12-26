// Corpo de cada pagina. Todo texto vem do locale (ctx.t); nada de string solta.
import { escapeHtml as h } from "../lib/markdown.mjs";
import { icon, mockFamilyMap, mockSos, mockChild, mockElder, mockGuard, MOCK_FOR_PILLAR } from "./svg.mjs";
import { storeBadge } from "./layout.mjs";

const pillarById = (t, id) => t.pillars.find((p) => p.id === id);

function pageHeader(ctx, { eyebrow, heading, lead }) {
  return `<section class="page-hero">
      <div class="container">
        ${eyebrow ? `<p class="eyebrow">${h(eyebrow)}</p>` : ""}
        <h1>${h(heading)}</h1>
        ${lead ? `<p class="lead">${ctx.md(lead)}</p>` : ""}
      </div>
    </section>`;
}

function checkList(items, ctx) {
  return `<ul class="check-list">${items.map((p) => `<li>${icon("check", "icon check")}<span>${ctx.md(p)}</span></li>`).join("")}</ul>`;
}

function note(ctx, text) {
  return `<aside class="note"><p><strong>${icon("info")} ${h(ctx.t.common.goodToKnow)}</strong></p><p>${ctx.md(text)}</p></aside>`;
}

// ---------------------------------------------------------------------------
export function home(ctx) {
  const { t } = ctx;
  const hm = t.home;
  const featuresUrl = ctx.url("features");

  const roles = t.roles
    .map((r) => `<li class="role-card">${icon(r.icon, "icon icon-lg")}<h3>${h(r.title)}</h3><p>${h(r.body)}</p></li>`)
    .join("");

  const pillars = t.pillars
    .map(
      (p) => `<li class="pillar-card">
          <span class="pillar-icon${p.id === "sos-silencioso" ? " is-danger" : ""}">${icon(p.icon)}</span>
          <h3><a href="${h(featuresUrl)}#${h(p.id)}">${h(p.title)}</a></h3>
          <p>${h(p.short)}</p>
        </li>`,
    )
    .join("");

  const spotlight = (id, mock, { dark = false, reverse = false } = {}) => {
    const p = pillarById(t, id);
    return `<section class="spotlight${dark ? " is-dark" : ""}" aria-labelledby="sp-${h(id)}">
      <div class="container spotlight-grid${reverse ? " is-reverse" : ""}">
        <div class="spotlight-text">
          <p class="pillar-icon${id === "sos-silencioso" ? " is-danger" : ""}">${icon(p.icon)}</p>
          <h2 id="sp-${h(id)}">${h(p.title)}</h2>
          <p class="lead">${h(p.short)}</p>
          <p>${h(p.lead)}</p>
          ${checkList(p.points.slice(0, 3), ctx)}
          <p><a class="link-arrow" href="${h(featuresUrl)}#${h(id)}">${h(t.common.learnMore)} ${icon("arrow")}</a></p>
        </div>
        <div class="spotlight-art">${mock(t.mock)}</div>
      </div>
    </section>`;
  };

  const steps = hm.how.steps
    .map((s, i) => `<li class="step"><span class="step-num" aria-hidden="true">${i + 1}</span><h3>${h(s.title)}</h3><p>${h(s.body)}</p></li>`)
    .join("");

  const privacyPoints = hm.privacy.points
    .map((p) => `<li><h3>${h(p.title)}</h3><p>${h(p.body)}</p></li>`)
    .join("");

  return `
    <section class="hero">
      <div class="container hero-grid">
        <div class="hero-text">
          <p class="eyebrow">${h(hm.hero.eyebrow)}</p>
          <h1>${h(hm.hero.title)}</h1>
          <p class="lead">${h(hm.hero.lead)}</p>
          <div class="cta-row">
            ${storeBadge(ctx)}
            <a class="btn btn-ghost" href="${h(featuresUrl)}">${h(hm.hero.secondary)} ${icon("arrow")}</a>
          </div>
          <p class="fineprint">${h(t.common.freeNote)} ${h(t.common.platformNote)}</p>
        </div>
        <div class="hero-art">${mockFamilyMap(t.mock)}</div>
      </div>
    </section>

    <section class="section" aria-labelledby="roles-title">
      <div class="container">
        <div class="section-head">
          <p class="eyebrow">${h(hm.roles.eyebrow)}</p>
          <h2 id="roles-title">${h(hm.roles.title)}</h2>
          <p class="lead">${h(hm.roles.lead)}</p>
        </div>
        <ul class="grid grid-4 roles">${roles}</ul>
      </div>
    </section>

    <section class="section section-alt" aria-labelledby="pillars-title">
      <div class="container">
        <div class="section-head">
          <p class="eyebrow">${h(hm.pillars.eyebrow)}</p>
          <h2 id="pillars-title">${h(hm.pillars.title)}</h2>
          <p class="lead">${h(hm.pillars.lead)}</p>
        </div>
        <ul class="grid grid-pillars">${pillars}</ul>
        <p class="center more"><a class="btn btn-secondary" href="${h(featuresUrl)}">${h(t.common.seeAllFeatures)} ${icon("arrow")}</a></p>
      </div>
    </section>

    ${spotlight("sos-silencioso", mockSos, { dark: true })}
    ${spotlight("controle-parental", mockChild, { reverse: true })}
    ${spotlight("modo-idoso", mockElder)}
    ${spotlight("modo-guarda", mockGuard, { dark: true, reverse: true })}

    <section class="section" aria-labelledby="how-title">
      <div class="container">
        <div class="section-head">
          <p class="eyebrow">${h(hm.how.eyebrow)}</p>
          <h2 id="how-title">${h(hm.how.title)}</h2>
        </div>
        <ol class="steps">${steps}</ol>
      </div>
    </section>

    <section class="section section-calm" aria-labelledby="privacy-title">
      <div class="container">
        <div class="section-head">
          <p class="eyebrow">${h(hm.privacy.eyebrow)}</p>
          <h2 id="privacy-title">${h(hm.privacy.title)}</h2>
          <p class="lead">${h(hm.privacy.lead)}</p>
        </div>
        <ul class="grid grid-2 privacy-points">${privacyPoints}</ul>
        <p class="center more"><a class="link-arrow" href="${h(ctx.url("security"))}">${h(hm.privacy.cta)} ${icon("arrow")}</a></p>
      </div>
    </section>

    <section class="section" aria-labelledby="faq-title">
      <div class="container narrow">
        <h2 id="faq-title" class="center">${h(hm.faq.title)}</h2>
        ${faqList(ctx, hm.faq.items)}
      </div>
    </section>

    ${finalCta(ctx)}`;
}

function faqList(ctx, items) {
  return `<div class="faq">${items
    .map((it) => `<details class="faq-item"><summary><h3>${h(it.q)}</h3></summary><div class="faq-answer"><p>${ctx.md(it.a)}</p></div></details>`)
    .join("")}</div>`;
}

function finalCta(ctx) {
  const { t } = ctx;
  return `<section class="final-cta" id="baixar" aria-labelledby="cta-title">
      <div class="container narrow center">
        <img class="cta-mark" src="/assets/img/mark-128.png" width="72" height="72" alt="">
        <h2 id="cta-title">${h(t.home.cta.title)}</h2>
        <p class="lead">${h(t.home.cta.body)}</p>
        <div class="cta-row center">${storeBadge(ctx, "is-light")}</div>
        <p class="fineprint">${h(t.common.freeNote)} ${h(t.common.platformNote)}</p>
      </div>
    </section>`;
}

// ---------------------------------------------------------------------------
export function features(ctx) {
  const { t } = ctx;
  const f = t.features;
  const toc = t.pillars.map((p) => `<li><a href="#${h(p.id)}">${icon(p.icon)} ${h(p.title)}</a></li>`).join("");
  const sections = t.pillars
    .map((p, i) => {
      const mock = MOCK_FOR_PILLAR[p.id];
      return `<section class="feature${i % 2 ? " is-reverse" : ""}" id="${h(p.id)}" aria-labelledby="h-${h(p.id)}">
        <div class="container feature-grid">
          <div class="feature-text">
            <p class="pillar-icon${p.id === "sos-silencioso" ? " is-danger" : ""}">${icon(p.icon)}</p>
            <h2 id="h-${h(p.id)}">${h(p.title)}</h2>
            <p class="lead">${h(p.short)}</p>
            <p>${h(p.lead)}</p>
            ${checkList(p.points, ctx)}
            ${note(ctx, p.note)}
          </div>
          <div class="feature-art">${mock ? mock(t.mock) : ""}</div>
        </div>
      </section>`;
    })
    .join("");
  return `${pageHeader(ctx, { eyebrow: f.eyebrow, heading: f.heading, lead: f.lead })}
    <nav class="container toc-chips" aria-label="${h(t.common.onThisPage)}"><ul>${toc}</ul></nav>
    ${sections}
    ${finalCta(ctx)}`;
}

// ---------------------------------------------------------------------------
export function whoFor(ctx) {
  const { t } = ctx;
  const w = t.whoFor;
  const featuresUrl = ctx.url("features");
  const mocks = { familias: mockChild, idosos: mockElder, viajantes: mockGuard };
  const sections = w.sections
    .map((s, i) => {
      const chips = s.pillars
        .map((id) => {
          const p = pillarById(t, id);
          return `<li><a href="${h(featuresUrl)}#${h(id)}">${icon(p.icon)} ${h(p.title)}</a></li>`;
        })
        .join("");
      const mock = mocks[s.id];
      return `<section class="feature${i % 2 ? " is-reverse" : ""}" id="${h(s.id)}" aria-labelledby="h-${h(s.id)}">
        <div class="container feature-grid">
          <div class="feature-text">
            <h2 id="h-${h(s.id)}">${h(s.title)}</h2>
            <p class="lead">${h(s.lead)}</p>
            ${checkList(s.points, ctx)}
            <ul class="chips">${chips}</ul>
          </div>
          <div class="feature-art">${mock ? mock(t.mock) : ""}</div>
        </div>
      </section>`;
    })
    .join("");
  const roles = t.roles
    .map((r) => `<li class="role-card">${icon(r.icon, "icon icon-lg")}<h3>${h(r.title)}</h3><p>${h(r.body)}</p></li>`)
    .join("");
  return `${pageHeader(ctx, { eyebrow: w.eyebrow, heading: w.heading, lead: w.lead })}
    <section class="section section-tight"><div class="container"><ul class="grid grid-4 roles">${roles}</ul></div></section>
    ${sections}
    ${finalCta(ctx)}`;
}

// ---------------------------------------------------------------------------
export function plans(ctx) {
  const { t } = ctx;
  const p = t.plans;
  // TODO(fundador): planos e precos. Esta pagina esta pronta para receber os
  // planos pagos, mas NENHUM preco foi definido. Nao inventar valores aqui.
  return `${pageHeader(ctx, { eyebrow: p.eyebrow, heading: p.heading, lead: p.lead })}
    <!-- PLACEHOLDER: planos/precos a definir pelo fundador (ver README "Placeholders"). -->
    <section class="section section-tight" data-placeholder="plans">
      <div class="container plans-grid">
        <article class="plan-card is-featured" aria-labelledby="plan-free">
          <h2 id="plan-free">${h(p.freeName)}</h2>
          <p class="plan-price">${h(p.freePrice)}</p>
          <p class="plan-label">${h(p.freeIncludes)}</p>
          ${checkList(p.freeItems, ctx)}
          <div class="cta-row">${storeBadge(ctx)}</div>
        </article>
        <article class="plan-card is-muted" aria-labelledby="plan-soon">
          <h2 id="plan-soon">${h(p.soonName)}</h2>
          <p class="plan-price">${h(p.soonPrice)}</p>
          <p>${h(p.soonBody)}</p>
        </article>
      </div>
    </section>`;
}

// ---------------------------------------------------------------------------
export function security(ctx) {
  const { t, cfg } = ctx;
  const s = t.security;
  const cards = s.sections.map((c) => `<li class="card"><h2>${h(c.title)}</h2><p>${h(c.body)}</p></li>`).join("");
  return `${pageHeader(ctx, { eyebrow: s.eyebrow, heading: s.heading, lead: s.lead })}
    <section class="section section-tight">
      <div class="container">
        <ul class="grid grid-2 cards">${cards}</ul>
      </div>
    </section>
    <section class="section section-alt">
      <div class="container grid grid-2">
        <div class="card">
          <h2>${h(s.siteTitle)}</h2>
          <p>${h(s.siteBody)}</p>
        </div>
        <div class="card">
          <h2>${h(s.reportTitle)}</h2>
          <p>${ctx.md(s.reportBody)}</p>
        </div>
      </div>
      <div class="container">
        <h2 class="h3">${h(s.linksTitle)}</h2>
        <ul class="chips">
          <li><a href="${h(ctx.url("privacy"))}">${h(t.footer.privacy)}</a></li>
          <li><a href="${h(ctx.url("terms"))}">${h(t.footer.terms)}</a></li>
          <li><a href="${h(ctx.url("deleteAccount"))}">${h(t.footer.deleteAccount)}</a></li>
          ${ctx.lang === "pt" ? `<li><a href="https://www.gov.br/anpd" rel="noopener noreferrer">ANPD</a></li>` : ""}
        </ul>
      </div>
    </section>`;
}

// ---------------------------------------------------------------------------
function formAttrs(ctx, kind) {
  const f = ctx.t.contact.form;
  return `data-contact-form="${kind}" data-api="${h(ctx.cfg.apiBase)}" data-lang="${h(ctx.lang)}" novalidate
        data-msg-sending="${h(f.sending)}" data-msg-success="${h(f.success)}"
        data-msg-error="${h(ctx.fill(f.error))}" data-msg-rate="${h(ctx.fill(f.rateLimited))}"
        data-msg-invalid="${h(f.invalid)}"`;
}

function honeypot(ctx) {
  return `<div class="hp" aria-hidden="true">
            <label for="website-${ctx.uid}">${h(ctx.t.contact.form.honeypot)}</label>
            <input type="text" id="website-${ctx.uid}" name="website" tabindex="-1" autocomplete="off">
          </div>`;
}

function field(id, label, input, hint = "") {
  return `<div class="field">
            <label for="${id}">${label}</label>
            ${input}
            ${hint ? `<p class="hint" id="${id}-hint">${hint}</p>` : ""}
          </div>`;
}

function req(ctx) {
  return ` <span class="req" aria-hidden="true">*</span><span class="visually-hidden"> (${h(ctx.t.contact.form.required)})</span>`;
}

export function contact(ctx) {
  const { t, cfg } = ctx;
  const c = t.contact;
  const f = c.form;
  const topics = Object.entries(f.topics).map(([k, v]) => `<option value="${h(k)}">${h(v)}</option>`).join("");
  return `${pageHeader(ctx, { eyebrow: c.eyebrow, heading: c.heading, lead: c.lead })}
    <section class="section section-tight">
      <div class="container contact-grid">
        <form class="form card" ${formAttrs(ctx, "contact")}>
          ${field("c-name", `${h(f.name)}${req(ctx)}`, `<input id="c-name" name="name" type="text" autocomplete="name" required maxlength="120">`)}
          ${field("c-email", `${h(f.email)}${req(ctx)}`, `<input id="c-email" name="email" type="email" autocomplete="email" required maxlength="200">`)}
          ${field("c-topic", `${h(f.topic)}${req(ctx)}`, `<select id="c-topic" name="topic" required><option value="">${h(f.topicPlaceholder)}</option>${topics}</select>`)}
          ${field("c-message", `${h(f.message)}${req(ctx)}`, `<textarea id="c-message" name="message" rows="6" required minlength="10" maxlength="5000" aria-describedby="c-message-hint"></textarea>`, h(f.messageHint))}
          ${honeypot(ctx)}
          <div class="field field-check">
            <input id="c-consent" name="consent" type="checkbox" required>
            <label for="c-consent">${ctx.md(f.consent)}${req(ctx)}</label>
          </div>
          <button class="btn btn-primary" type="submit">${h(f.submit)}</button>
          <p class="form-status" role="status" aria-live="polite"></p>
          <noscript><p class="note">${ctx.md(t.common.orWriteTo)}</p></noscript>
        </form>
        <aside class="contact-aside">
          <h2 class="h3">${h(c.asideTitle)}</h2>
          <ul class="aside-list">
            <li>${icon("mail")}<span>${ctx.md(t.common.orWriteTo)}</span></li>
            <li>${icon("info")}<span>${ctx.md(c.asideSupport)}</span></li>
            <li>${icon("shield")}<span>${ctx.md(c.asidePrivacy)}</span></li>
            <li>${icon("lock")}<span>${ctx.md(c.asideDelete)}</span></li>
          </ul>
          <p class="note note-danger">${icon("sos")} ${h(c.asideEmergency)}</p>
        </aside>
      </div>
    </section>`;
}

// ---------------------------------------------------------------------------
export function deleteAccount(ctx) {
  const { t, cfg } = ctx;
  const d = t.deleteAccount;
  const f = d.form;
  const steps = d.appSteps.map((s) => `<li>${ctx.md(s)}</li>`).join("");
  const list = (items) => `<ul class="bullets">${items.map((x) => `<li>${ctx.md(x)}</li>`).join("")}</ul>`;
  return `${pageHeader(ctx, { eyebrow: d.eyebrow, heading: d.heading, lead: d.lead })}
    <section class="section section-tight">
      <div class="container grid grid-2 delete-grid">
        <div class="card">
          <h2>${h(d.appTitle)}</h2>
          <ol class="numbered">${steps}</ol>
          <p>${h(d.appNote)}</p>
          <p class="fineprint">${h(d.uninstallNote)}</p>
        </div>
        <form class="form card" ${formAttrs(ctx, "delete")} data-message-prefix="${h(f.messagePrefix)}">
          <h2>${h(d.webTitle)}</h2>
          <p>${h(d.webLead)}</p>
          ${field("d-name", `${h(f.name)}${req(ctx)}`, `<input id="d-name" name="name" type="text" autocomplete="name" required maxlength="120">`)}
          ${field("d-email", `${h(f.email)}${req(ctx)}`, `<input id="d-email" name="email" type="email" autocomplete="email" required maxlength="200">`)}
          ${field("d-details", h(f.details), `<textarea id="d-details" name="details" rows="3" maxlength="3000"></textarea>`)}
          ${honeypot(ctx)}
          <div class="field field-check">
            <input id="d-confirm" name="consent" type="checkbox" required>
            <label for="d-confirm">${h(f.confirm)}${req(ctx)}</label>
          </div>
          <p class="fineprint">${ctx.md(f.privacyNote)}</p>
          <button class="btn btn-danger" type="submit">${h(f.submit)}</button>
          <p class="form-status" role="status" aria-live="polite"></p>
          <noscript><p class="note">${ctx.md(t.common.orWriteTo)}</p></noscript>
        </form>
      </div>
    </section>
    <section class="section section-alt">
      <div class="container grid grid-2">
        <div class="card"><h2>${h(d.deletedTitle)}</h2>${list(d.deleted)}</div>
        <div class="card"><h2>${h(d.keptTitle)}</h2>${list(d.kept)}
          <h2 class="h3">${h(d.deadlineTitle)}</h2><p>${h(ctx.fill(d.deadline))}</p>
          <h2 class="h3">${h(d.familyTitle)}</h2><p>${h(d.family)}</p>
        </div>
      </div>
    </section>`;
}

// ---------------------------------------------------------------------------
export function legal(ctx, doc) {
  const { t, lang } = ctx;
  const toc = doc.headings
    .filter((x) => x.level === 2)
    .map((x) => `<li><a href="#${h(x.id)}">${h(x.text)}</a></li>`)
    .join("");
  const notices = [];
  if (lang !== "pt") notices.push(`<p class="note" lang="${h(t.meta.htmlLang)}">${icon("globe")} ${h(t.legal.officialPt)}</p>`);
  if (doc.draft) notices.push(`<p class="note note-warning">${icon("info")} ${h(t.legal.draftWarning)}</p>`);
  return `<section class="page-hero">
      <div class="container">
        <h1${lang !== "pt" ? ' lang="pt-BR"' : ""}>${h(doc.title)}</h1>
        ${notices.join("\n")}
      </div>
    </section>
    <section class="section section-tight">
      <div class="container legal-grid">
        ${toc ? `<nav class="legal-toc" aria-label="${h(t.common.onThisPage)}"><p class="toc-title">${h(t.common.onThisPage)}</p><ul>${toc}</ul></nav>` : ""}
        <article class="prose" lang="pt-BR">
${doc.html}
        </article>
      </div>
    </section>`;
}

// ---------------------------------------------------------------------------
export function notFound(ctx, all) {
  // Uma pagina 404 so (o Static Web Apps tem um unico override): mostra as 4 linguas.
  const blocks = all
    .map(({ t, homeUrl }) => `<div class="nf-block" lang="${h(t.meta.htmlLang)}">
        <h2>${h(t.notFound.heading)}</h2>
        <p>${h(t.notFound.body)}</p>
        <p><a class="btn btn-secondary btn-sm" href="${h(homeUrl)}">${h(t.notFound.home)}</a></p>
      </div>`)
    .join("");
  return `<section class="page-hero">
      <div class="container narrow center">
        <p class="nf-code" aria-hidden="true">404</p>
        <h1>${h(ctx.t.notFound.heading)}</h1>
      </div>
    </section>
    <section class="section section-tight"><div class="container grid grid-2">${blocks}</div></section>`;
}

// ---------------------------------------------------------------------------
export function join(ctx, all) {
  // Fallback web do link de convite (app.wardyou.com/join?familyInvite=CODE).
  // O codigo e lido no navegador (site.js) e so aceito no alfabeto A-Z0-9.
  const blocks = all
    .map(({ t, lang }) => `<div class="join-block" data-join-lang="${h(lang)}" lang="${h(t.meta.htmlLang)}"${lang === "pt" ? "" : " hidden"}>
        <h1>${h(t.join.heading)}</h1>
        <p>${h(t.join.body)}</p>
        <p class="join-code-wrap" hidden><span class="join-code-label">${h(t.join.codeLabel)}</span> <code class="join-code"></code></p>
        <p><a class="btn btn-primary join-open" href="wardyou://join">${h(t.join.open)}</a></p>
        <p class="fineprint">${h(t.join.noApp)}</p>
      </div>`)
    .join("");
  return `<section class="page-hero join">
      <div class="container narrow center">
        <img class="cta-mark" src="/assets/img/mark-128.png" width="72" height="72" alt="">
        ${blocks}
        <div class="cta-row center">${storeBadge(ctx)}</div>
      </div>
    </section>`;
}
