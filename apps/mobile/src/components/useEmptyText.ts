import { useTranslation } from "react-i18next";
import { useConnection } from "@/stores/connection";

/**
 * Text for an empty list. While the server is not answering, "empty" is not
 * something we know: an elder offline would read "no medicine today".
 */
export function useEmptyText() {
  const { t } = useTranslation();
  const failed = useConnection((s) => s.hasError);
  return (key: string, options?: Record<string, unknown>): string =>
    failed ? t("common.loadError") : t(key, options ?? {});
}
