import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/components/ui";
import type { FamilySummaryDto } from "@/services/api/types";

/** Family the screen is about. Someone can be in several (separated parents, an
 *  aunt who helps two homes); these screens used to take the first one only. */
export function useChosenFamily(families: FamilySummaryDto[]) {
  const [picked, setPicked] = useState<string | null>(null);
  const active = families.filter((f) => f.myStatus !== 0);
  const familyId = active.find((f) => f.id === picked)?.id ?? active[0]?.id;
  return { active, familyId, choose: setPicked };
}

/** One button per family; nothing at all for the usual single family. */
export function FamilyPicker({
  families,
  value,
  onChange,
}: {
  families: FamilySummaryDto[];
  value: string | undefined;
  onChange: (id: string) => void;
}) {
  if (families.length < 2) return null;
  return (
    <View accessibilityRole="radiogroup" className="mt-2 flex-row flex-wrap gap-2">
      {families.map((f) => {
        const on = f.id === value;
        return (
          <Pressable
            key={f.id}
            accessibilityRole="radio"
            accessibilityLabel={f.name}
            accessibilityState={{ checked: on }}
            onPress={() => onChange(f.id)}
            className={`min-h-[44px] max-w-full justify-center rounded-full px-4 active:opacity-70 ${on ? "bg-brand-500" : "bg-surface-alt"}`}
          >
            <Text variant="label" numberOfLines={1} className={on ? "text-white" : "text-ink"}>
              {f.name}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
