// Logica pura (sem expo/React Native) para ser testada em Node puro.

/**
 * Tag BCP-47 para formatar datas/numeros: idioma ESCOLHIDO NO APP + regiao do
 * APARELHO. So o idioma ("en") faz o ICU assumir en-US, e um britanico,
 * australiano ou indiano veria "12/05" lido como mes/dia (MM/DD) em vez de
 * dia/mes. Com a regiao ("en-GB", "pt-PT", "es-MX", "fr-CA") o formato local
 * sai certo, sem perder o idioma do app (nao usamos o idioma do SO).
 */
export function composeLocaleTag(language: string | null | undefined, regionCode: string | null | undefined): string {
  const lang = (language ?? "").split(/[-_]/)[0].toLowerCase() || "en";
  const region = (regionCode ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(region)) return lang;
  const tag = `${lang}-${region}`;
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([tag]).length > 0 ? tag : lang;
  } catch {
    return lang;
  }
}
