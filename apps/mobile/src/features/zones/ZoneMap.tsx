import { MapPreview } from "@/components/ui";

export interface ZoneMapProps {
  latitude: number;
  longitude: number;
  radiusMeters: number;
  /** The person tapped a new center on the map. */
  onPick: (center: { latitude: number; longitude: number }) => void;
}

// Web fallback — react-native-maps is native only (see ZoneMap.native.tsx).
export function ZoneMap({ latitude, longitude }: ZoneMapProps) {
  return <MapPreview latitude={latitude} longitude={longitude} height={260} />;
}
