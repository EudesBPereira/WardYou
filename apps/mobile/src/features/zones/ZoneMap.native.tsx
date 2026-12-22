import { useEffect, useRef } from "react";
import { View } from "react-native";
import MapView, { Circle, Marker, PROVIDER_GOOGLE } from "react-native-maps";
import { colors } from "@/theme";
import type { ZoneMapProps } from "./ZoneMap";

/** Region that shows the whole circle with some air around it. */
function regionFor(latitude: number, longitude: number, radiusMeters: number) {
  const delta = Math.max(0.005, (radiusMeters * 3) / 111_000);
  return { latitude, longitude, latitudeDelta: delta, longitudeDelta: delta };
}

/** Where the zone is and how far it reaches. Tapping the map, or dragging the pin, picks a new center. */
export function ZoneMap({ latitude, longitude, radiusMeters, onPick }: ZoneMapProps) {
  const mapRef = useRef<MapView>(null);

  useEffect(() => {
    mapRef.current?.animateToRegion(regionFor(latitude, longitude, radiusMeters), 400);
  }, [latitude, longitude, radiusMeters]);

  return (
    <View className="overflow-hidden rounded-2xl" style={{ height: 260 }}>
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={{ flex: 1 }}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        initialRegion={regionFor(latitude, longitude, radiusMeters)}
        onPress={(e) => onPick(e.nativeEvent.coordinate)}
      >
        <Circle
          center={{ latitude, longitude }}
          radius={radiusMeters}
          strokeWidth={2}
          strokeColor={colors.brand[500]}
          fillColor={`${colors.brand[500]}33`}
        />
        {/* Dragging the pin moves the zone: before, a drag over the zone only panned
            the map and the center stayed where it was. */}
        <Marker
          coordinate={{ latitude, longitude }}
          pinColor={colors.brand[500]}
          draggable
          onDragEnd={(e) => onPick(e.nativeEvent.coordinate)}
        />
      </MapView>
    </View>
  );
}
