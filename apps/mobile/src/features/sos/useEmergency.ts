import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { getLocales } from "expo-localization";
import {
  emergencyForRegion,
  formatEmergencyList,
  type EmergencyInfo,
  type EmergencyService,
} from "./emergencyNumbers";

/** Numeros de emergencia do pais configurado no aparelho (Regiao do sistema). */
export function deviceEmergency(): EmergencyInfo {
  return emergencyForRegion(getLocales()[0]?.regionCode);
}

/**
 * Numeros de emergencia do pais + o texto falado ("190 (Policia), 192 (SAMU)
 * ou 193 (Bombeiros)") para interpolar como `{{emergency}}` nas strings.
 */
export function useEmergency() {
  const { t } = useTranslation();
  return useMemo(() => {
    const info = deviceEmergency();
    const label = (service: EmergencyService) => t(`sos.emergency.${service}`);
    return {
      ...info,
      label,
      text: formatEmergencyList(info.numbers, label, t("sos.emergency.or")),
    };
    // `t` muda quando o idioma muda.
  }, [t]);
}
