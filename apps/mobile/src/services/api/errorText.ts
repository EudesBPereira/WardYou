import type { TFunction } from "i18next";

/**
 * O que mostrar quando uma chamada falha: `errors.<codigo do servidor>` no
 * idioma do app, ou um texto generico. NUNCA `error.message`: a mensagem do
 * servidor existe so em portugues (serve para log), e quem usava o app em
 * ingles via "E-mail ou senha invalidos." no login.
 *
 * Para um erro novo aparecer com texto proprio: devolva um `code` estavel na
 * API e crie a chave em `errors` nos 4 idiomas.
 */
export function apiErrorText(error: unknown, t: TFunction): string {
  const e = error as { name?: string; code?: unknown; status?: number } | null;
  if (e?.name === "NetworkError") return t("errors.network");
  if (typeof e?.code === "string" && /^[A-Za-z_]+$/.test(e.code)) {
    const key = `errors.${e.code}`;
    const text = t(key, { defaultValue: "" });
    if (text && text !== key) return text;
  }
  if (e?.status === 429) return t("errors.TooManyRequests");
  return t("errors.generic");
}
