// Logica pura (sem expo/React Native) para ser testada em Node puro.

export interface LatLng {
  latitude: number;
  longitude: number;
}

/** Pais desconhecido: o mundo, visto de longe (ver `defaultMapDelta`), e nao a cidade de um pais. */
export const WORLD_CENTER: LatLng = { latitude: 20, longitude: 0 };

// Uma cidade grande por pais (so um ponto de partida neutro no mapa).
const CITY: Record<string, LatLng> = {
  BR: { latitude: -23.5505, longitude: -46.6333 },
  PT: { latitude: 38.7223, longitude: -9.1393 },
  ES: { latitude: 40.4168, longitude: -3.7038 },
  FR: { latitude: 48.8566, longitude: 2.3522 },
  DE: { latitude: 52.52, longitude: 13.405 },
  IT: { latitude: 41.9028, longitude: 12.4964 },
  GB: { latitude: 51.5074, longitude: -0.1278 },
  IE: { latitude: 53.3498, longitude: -6.2603 },
  NL: { latitude: 52.3676, longitude: 4.9041 },
  BE: { latitude: 50.8503, longitude: 4.3517 },
  CH: { latitude: 46.9481, longitude: 7.4474 },
  AT: { latitude: 48.2082, longitude: 16.3738 },
  US: { latitude: 40.7128, longitude: -74.006 },
  CA: { latitude: 43.6532, longitude: -79.3832 },
  MX: { latitude: 19.4326, longitude: -99.1332 },
  AR: { latitude: -34.6037, longitude: -58.3816 },
  CO: { latitude: 4.711, longitude: -74.0721 },
  CL: { latitude: -33.4489, longitude: -70.6693 },
  PE: { latitude: -12.0464, longitude: -77.0428 },
  UY: { latitude: -34.9011, longitude: -56.1645 },
  AO: { latitude: -8.8383, longitude: 13.2344 },
  MZ: { latitude: -25.9692, longitude: 32.5732 },
  AU: { latitude: -33.8688, longitude: 151.2093 },
  JP: { latitude: 35.6762, longitude: 139.6503 },
  IN: { latitude: 28.6139, longitude: 77.209 },
  ZA: { latitude: -26.2041, longitude: 28.0473 },
};

/** Ponto inicial do mapa sem posicao conhecida: cidade do pais do aparelho, senao o mundo. */
export function defaultMapCenter(regionCode: string | null | undefined): LatLng {
  const r = (regionCode ?? "").trim().toUpperCase();
  return CITY[r] ?? WORLD_CENTER;
}

/** Zoom que combina com `defaultMapCenter`: uma cidade de perto, o mundo de longe. */
export function defaultMapDelta(regionCode: string | null | undefined): number {
  return (regionCode ?? "").trim().toUpperCase() in CITY ? 0.09 : 90;
}
