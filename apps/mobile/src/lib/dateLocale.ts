import { getLocales } from "expo-localization";
import { composeLocaleTag } from "./localeTag";

/** Locale para `toLocale*String`/`Intl.DateTimeFormat`: idioma do app + regiao do aparelho. */
export function dateLocale(language: string | null | undefined): string {
  return composeLocaleTag(language, getLocales()[0]?.regionCode);
}
