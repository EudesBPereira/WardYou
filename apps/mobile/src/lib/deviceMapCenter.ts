import { getLocales } from "expo-localization";
import { defaultMapCenter, defaultMapDelta, type LatLng } from "./mapCenter";

/** Ponto inicial do mapa quando nao ha nenhuma posicao: cidade do pais do aparelho. */
export function deviceMapCenter(): LatLng {
  return defaultMapCenter(getLocales()[0]?.regionCode);
}

/** O mesmo ponto como regiao do mapa, com o zoom que combina. */
export function deviceMapRegion() {
  const delta = defaultMapDelta(getLocales()[0]?.regionCode);
  return { ...deviceMapCenter(), latitudeDelta: delta, longitudeDelta: delta };
}
