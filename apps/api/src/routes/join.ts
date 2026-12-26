import type { FastifyInstance } from "fastify";
import type { PushLang } from "../lib/pushMessages.js";
import { pickLanguage } from "../lib/requestLanguage.js";

/** Quem abre o link ainda nao tem o app: o idioma vem do navegador. */
const COPY: Record<PushLang, { title: string; h1: string; lead: string; label: string; open: string; help: string; path: string }> = {
  pt: { title: "Convite WardYou", h1: "Convite para uma família no WardYou", lead: "Abra o app e entre com o código abaixo.", label: "Seu código", open: "Abrir no WardYou", help: "Não tem o app? Instale o WardYou e use o código acima em", path: "Família → Entrar por código" },
  en: { title: "WardYou invitation", h1: "You're invited to a family on WardYou", lead: "Open the app and join with the code below.", label: "Your code", open: "Open in WardYou", help: "Don't have the app? Install WardYou and use the code above in", path: "Family → Join with a code" },
  es: { title: "Invitación de WardYou", h1: "Te invitaron a una familia en WardYou", lead: "Abre la app y únete con este código.", label: "Tu código", open: "Abrir en WardYou", help: "¿No tienes la app? Instala WardYou y usa el código en", path: "Familia → Unirse con un código" },
  fr: { title: "Invitation WardYou", h1: "Vous êtes invité dans une famille sur WardYou", lead: "Ouvrez l'app et rejoignez-la avec le code ci-dessous.", label: "Votre code", open: "Ouvrir dans WardYou", help: "Vous n'avez pas l'app ? Installez WardYou et utilisez le code dans", path: "Famille → Rejoindre avec un code" },
};

/**
 * Landing publica do convite de familia.
 *
 * Existe porque o link que ia no WhatsApp apontava para `app.wardyou.com`, que
 * NAO tem DNS — ou seja, todo convite compartilhado levava a lugar nenhum. Esta
 * pagina roda no proprio dominio da API, entao o link funciona hoje, sem
 * depender de infra que ainda nao existe. Quando o dominio proprio subir, basta
 * apontar `INVITE_BASE_URL` para la e nada mais muda.
 *
 * Nao valida o codigo de proposito: validar exigiria expor se um convite existe
 * para quem so tem o link, o que vaza informacao sobre familias alheias. Quem
 * decide e o app, ja autenticado.
 */
export async function registerJoinRoutes(app: FastifyInstance) {
  app.get("/join", async (request, reply) => {
    const query = request.query as { familyInvite?: string; code?: string; lang?: string };
    const raw = (query.familyInvite ?? query.code ?? "").trim().toUpperCase();
    // So o alfabeto usado na geracao (CODE_ALPHABET) — evita refletir HTML.
    const code = /^[A-Z0-9]{4,16}$/.test(raw) ? raw : "";
    reply.type("text/html; charset=utf-8").header("vary", "accept-language");
    return joinPage(code, pickLanguage(query.lang, request.headers["accept-language"]));
  });

  // Forma de caminho: /join/CODE
  app.get("/join/:code", async (request, reply) => {
    const { code: raw } = request.params as { code: string };
    const code = /^[A-Z0-9]{4,16}$/.test((raw ?? "").toUpperCase()) ? raw.toUpperCase() : "";
    const { lang } = request.query as { lang?: string };
    reply.type("text/html; charset=utf-8").header("vary", "accept-language");
    return joinPage(code, pickLanguage(lang, request.headers["accept-language"]));
  });
}

export function joinPage(code: string, lang: PushLang): string {
  const c = COPY[lang];
  const deepLink = code ? `wardyou://join/${code}` : "wardyou://join";
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${c.title}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    background: #F4F7F8; color: #0B1F33; padding: 24px;
    font-family: -apple-system, "Segoe UI", Roboto, system-ui, sans-serif;
  }
  .card {
    background: #fff; border: 1px solid #DCE4E7; border-radius: 16px;
    padding: 32px 24px; max-width: 380px; width: 100%; text-align: center;
    box-shadow: 0 8px 24px -12px rgba(11,31,51,.18);
  }
  .shield { width: 56px; height: 56px; margin: 0 auto 20px; display: block; }
  h1 { font-size: 21px; margin: 0 0 8px; letter-spacing: -.01em; }
  p { color: #5A6B7B; font-size: 15px; line-height: 1.55; margin: 0 0 24px; }
  .rotulo {
    font-size: 11px; letter-spacing: .12em; text-transform: uppercase;
    color: #8A99A6; font-weight: 600; margin-bottom: 8px;
  }
  .codigo {
    font-family: "SF Mono", ui-monospace, Menlo, Consolas, monospace;
    font-size: 30px; font-weight: 700; letter-spacing: .12em; color: #0B1F33;
    background: #EAF0F1; border-radius: 12px; padding: 16px 12px;
    margin-bottom: 20px; user-select: all; -webkit-user-select: all; word-break: break-all;
  }
  a.botao {
    display: block; background: #1875BE; color: #fff; text-decoration: none;
    font-weight: 600; font-size: 16px; padding: 15px; border-radius: 12px;
  }
  .ajuda { font-size: 13px; color: #8A99A6; margin: 18px 0 0; }
</style>
</head>
<body>
  <div class="card">
    <svg class="shield" viewBox="0 0 34 38" fill="none" aria-hidden="true">
      <path d="M17 2 3 8v11c0 8.4 5.8 15 14 17 8.2-2 14-8.6 14-17V8L17 2Z" fill="#1875BE"/>
      <path d="M17 2 3 8v11c0 8.4 5.8 15 14 17V2Z" fill="#77CCDE"/>
      <path d="M11 15.5l4.2 6 7-9" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    <h1>${c.h1}</h1>
    <p>${c.lead}</p>
    ${code ? `<div class="rotulo">${c.label}</div><div class="codigo">${code}</div>` : ""}
    <a class="botao" href="${deepLink}">${c.open}</a>
    <p class="ajuda">${c.help}<br>${c.path}</p>
  </div>
</body>
</html>`;
}
