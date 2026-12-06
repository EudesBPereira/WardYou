// Documentos legais e versoes de texto de consentimento.
//
// Logica pura (sem React Native) para poder ser testada em Node puro.

/** Versao dos Termos de Uso + Politica de Privacidade aceitos no cadastro (K1).
 *  Mude junto com o texto publicado em wardyou.com. */
export const TERMS_VERSION = "2026-12-06";

/** Versao do texto de consentimento parental em destaque (K2), mostrado quando
 *  o responsavel aprova uma crianca. Mude junto com `parentalConsent.*` nos locales. */
export const PARENTAL_CONSENT_TEXT_VERSION = "2026-12-06";

/** Versao do texto dos consentimentos propriamente ditos (localizacao, saude, bateria...),
 *  gravada em `user_consents.Version` / `family_consents.Version`. */
export const CONSENT_TEXT_VERSION = "2026-12-06";

const SITE = "https://wardyou.com";

type LegalKind = "terms" | "privacy";

// Slugs conferidos em apps/website/dist (cada idioma tem os seus).
const LEGAL_PATHS: Record<string, Record<LegalKind, string>> = {
  pt: { terms: "/termos-de-uso/", privacy: "/politica-de-privacidade/" },
  en: { terms: "/en/terms-of-use/", privacy: "/en/privacy-policy/" },
  es: { terms: "/es/terminos-de-uso/", privacy: "/es/politica-de-privacidad/" },
  fr: { terms: "/fr/conditions-d-utilisation/", privacy: "/fr/politique-de-confidentialite/" },
};

/** URL publica do documento no idioma do app (cai para ingles se desconhecido). */
export function legalUrl(kind: LegalKind, language: string): string {
  const lang = (language || "en").slice(0, 2).toLowerCase();
  const paths = LEGAL_PATHS[lang] ?? LEGAL_PATHS.en;
  return SITE + paths[kind];
}

/** Ano de nascimento digitado: so aceita 4 digitos entre 1900 e o ano atual. */
export function parseBirthYear(raw: string, now: Date = new Date()): number | null {
  const s = raw.trim();
  if (!/^\d{4}$/.test(s)) return null;
  const year = Number(s);
  if (year < 1900 || year > now.getFullYear()) return null;
  return year;
}

/** Idade aproximada (so pelo ano); pode errar em 1 ano. */
export function approxAge(birthYear: number, now: Date = new Date()): number {
  return now.getFullYear() - birthYear;
}

/** K8: convite com papel tem 11 caracteres e o 1o e o papel (C/E/M/G); sem papel tem 10.
 *  Usado so para MOSTRAR "convite como Crianca" -- quem decide e o servidor. */
export type InviteRole = "child" | "elder" | "member" | "guardian";
const INVITE_ROLE_BY_PREFIX: Record<string, InviteRole> = {
  C: "child",
  E: "elder",
  M: "member",
  G: "guardian",
};

export function roleFromInviteCode(code: string | null | undefined): InviteRole | null {
  const c = (code ?? "").trim().toUpperCase();
  if (c.length !== 11) return null;
  return INVITE_ROLE_BY_PREFIX[c[0]] ?? null;
}
