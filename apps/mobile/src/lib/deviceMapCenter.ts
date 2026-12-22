import { getLocales } from "expo-localization";
import { defaultMapCenter, type LatLng } from "./mapCenter";

/** Ponto inicial do mapa quando nao ha nenhuma posicao: cidade do pais do aparelho. */
export function deviceMapCenter(): LatLng {
  return defaultMapCenter(getLocales()[0]?.regionCode);
}
