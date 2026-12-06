import { useTranslation } from "react-i18next";
import { agoParts } from "./timeAgo";

/** "agora" / "há 3 min" / "há 2 h" / "há 4 dias", traduzido (common.ago.*). */
export function useAgoLabel() {
  const { t } = useTranslation();
  return (iso: string | null | undefined): string | null => {
    const p = agoParts(iso);
    if (!p) return null;
    if (p.unit === "now") return t("common.ago.now");
    return t(`common.ago.${p.unit}`, { count: p.value });
  };
}
