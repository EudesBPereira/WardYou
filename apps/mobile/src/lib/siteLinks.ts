// Links publicos de wardyou.com alem dos documentos legais (esses ficam em legal.ts).
// Slugs conferidos em apps/website/dist -- cada idioma tem o seu.

const SITE = "https://wardyou.com";

/** Caixa de contato -- a mesma que o formulario de /contato/ entrega (CONTACT_TO). */
export const CONTACT_EMAIL = "contato@wardyou.com";

/** "home" e o link do "Compartilhar o WardYou". */
type SitePage = "home" | "kids" | "contact" | "deleteAccount";

const PATHS: Record<string, Record<SitePage, string>> = {
  pt: { home: "/", kids: "/criancas/", contact: "/contato/", deleteAccount: "/excluir-conta/" },
  en: { home: "/en/", kids: "/en/kids/", contact: "/en/contact/", deleteAccount: "/en/delete-account/" },
  es: { home: "/es/", kids: "/es/ninos/", contact: "/es/contacto/", deleteAccount: "/es/eliminar-cuenta/" },
  fr: { home: "/fr/", kids: "/fr/enfants/", contact: "/fr/contact/", deleteAccount: "/fr/supprimer-le-compte/" },
};

export function siteUrl(page: SitePage, language: string): string {
  const lang = (language || "en").slice(0, 2).toLowerCase();
  return SITE + (PATHS[lang] ?? PATHS.en)[page];
}
