import { Linking } from "react-native";
import { useTranslation } from "react-i18next";
import { Text, type TextProps } from "@/components/ui";
import { legalUrl } from "@/lib/legal";

/**
 * Renderiza uma string traduzida com marcadores <terms>...</terms> e
 * <privacy>...</privacy> como links que abrem no NAVEGADOR (wardyou.com).
 * O marcador fica dentro da string do locale para cada idioma poder ordenar
 * a frase do jeito dele.
 */
export function openLegal(kind: "terms" | "privacy", language: string) {
  Linking.openURL(legalUrl(kind, language)).catch(() => {});
}

export function splitLegalMarkup(
  text: string,
): { text: string; kind?: "terms" | "privacy" }[] {
  const parts: { text: string; kind?: "terms" | "privacy" }[] = [];
  const re = /<(terms|privacy)>(.*?)<\/\1>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index) });
    parts.push({ text: m[2], kind: m[1] as "terms" | "privacy" });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

interface Props extends Omit<TextProps, "children"> {
  /** Chave i18n cujo valor contem <terms>..</terms> e/ou <privacy>..</privacy>. */
  i18nKey: string;
}

export function LegalLinkedText({ i18nKey, ...rest }: Props) {
  const { t, i18n } = useTranslation();
  const parts = splitLegalMarkup(t(i18nKey));
  return (
    <Text {...rest}>
      {parts.map((p, i) =>
        p.kind ? (
          <Text
            key={i}
            variant={rest.variant}
            // Brand blue is unreadable on the dark SOS screen.
            color={rest.color === "inverse" ? "inverse" : "brand"}
            accessibilityRole="link"
            onPress={() => openLegal(p.kind as "terms" | "privacy", i18n.language)}
            className="underline"
          >
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </Text>
  );
}
