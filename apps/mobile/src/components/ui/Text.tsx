import { Text as RNText, type TextProps as RNTextProps } from "react-native";
import { cn } from "@/lib/cn";
import { useTypeScale, type TypeScale } from "./typeScale";

export type TextVariant =
  | "display" // hero numbers / splash
  | "h1"
  | "h2"
  | "title"
  | "body"
  | "body-strong"
  | "label"
  | "caption"
  | "mono"; // data, timestamps, codes

export type TextColor =
  | "default"
  | "muted"
  | "subtle"
  | "inverse"
  | "brand"
  | "safe"
  | "danger";

const variantClass: Record<TextVariant, string> = {
  display: "font-display-bold text-5xl leading-tight",
  h1: "font-display-bold text-3xl leading-tight",
  h2: "font-display text-2xl leading-snug",
  title: "font-body-semibold text-lg leading-snug",
  body: "font-body text-base leading-relaxed",
  "body-strong": "font-body-semibold text-base leading-relaxed",
  label: "font-body-medium text-sm leading-normal",
  caption: "font-body text-xs leading-normal",
  mono: "font-mono text-sm leading-normal",
};

// Escala do perfil idoso (ver typeScale.tsx): corpo 20, titulos 26, e o menor
// texto da escala e 16 px. Os tamanhos sao arbitrarios de proposito -- a
// escala padrao do Tailwind nao tem 26.
const elderVariantClass: Record<TextVariant, string> = {
  display: "font-display-bold text-6xl leading-tight",
  h1: "font-display-bold text-[36px] leading-tight",
  h2: "font-display text-[30px] leading-snug",
  title: "font-body-semibold text-[26px] leading-snug",
  body: "font-body text-xl leading-relaxed",
  "body-strong": "font-body-semibold text-xl leading-relaxed",
  label: "font-body-medium text-lg leading-normal",
  caption: "font-body text-base leading-normal",
  mono: "font-mono text-base leading-normal",
};

const scaleClass: Record<TypeScale, Record<TextVariant, string>> = {
  default: variantClass,
  elder: elderVariantClass,
};

// Cores de TEXTO. Medidas sobre branco / fundo / surface-alt (WCAG, >= 4.5:1):
// os tons *-500 de brand, safe e danger NAO servem como texto -- ficam para
// fundos, icones e bordas. safe-700 5.9:1, danger-600 5.4:1, brand-600 6.8:1.
const colorClass: Record<TextColor, string> = {
  default: "text-ink",
  muted: "text-ink-muted",
  subtle: "text-ink-subtle",
  inverse: "text-ink-inverse",
  brand: "text-brand-600",
  safe: "text-safe-700",
  danger: "text-danger-600",
};

export interface TextProps extends RNTextProps {
  variant?: TextVariant;
  color?: TextColor;
  className?: string;
}

export function Text({
  variant = "body",
  color = "default",
  className,
  ...props
}: TextProps) {
  const scale = useTypeScale();
  return (
    <RNText
      className={cn(scaleClass[scale][variant], colorClass[color], className)}
      {...props}
    />
  );
}
