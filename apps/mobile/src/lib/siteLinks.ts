// Links publicos de wardyou.com alem dos documentos legais (esses ficam em legal.ts).
// Slugs conferidos em apps/website/dist -- cada idioma tem o seu.

const SITE = "https://wardyou.com";

/** Pagina inicial publica (usada no "Compartilhar o WardYou"). */
export const SITE_HOME = SITE;

/** Caixa de contato -- a mesma que o formulario de /contato/ entrega (CONTACT_TO). */
export const CONTACT_EMAIL = "contato@wardyou.com";

type SitePage = "kids" | "contact" | "deleteAccount";

const PATHS: Record<string, Record<SitePage, string>> = {
  pt: { kids: "/criancas/", contact: "/contato/", deleteAccount: "/excluir-conta/" },
  en: { kids: "/en/kids/", contact: "/en/contact/", deleteAccount: "/en/delete-account/" },
  es: { kids: "/es/ninos/", contact: "/es/contacto/", deleteAccount: "/es/eliminar-cuenta/" },
  fr: { kids: "/fr/enfants/", contact: "/fr/contact/", deleteAccount: "/fr/supprimer-le-compte/" },
};

export function siteUrl(page: SitePage, language: string): string {
  const lang = (language || "en").slice(0, 2).toLowerCase();
  return SITE + (PATHS[lang] ?? PATHS.en)[page];
}
