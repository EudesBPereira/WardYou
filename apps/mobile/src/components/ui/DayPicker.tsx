import { View, Pressable } from "react-native";
import { useTranslation } from "react-i18next";
import { Text } from "./Text";
import { weekStartsOn } from "@/lib/deviceRegion";
import { weekOrder } from "@/lib/regional";

// Bitmask: bit0 = Monday … bit6 = Sunday (matches the backend DaysOfWeek).
// Only the DISPLAY order follows the phone's region; the mask never changes.

export interface DayPickerProps {
  value: number;
  onChange: (value: number) => void;
  labels: string[]; // 7 short labels, Mon→Sun (visual only)
  /** 7 nomes completos, Mon→Sun, lidos pelo leitor de tela. As letras curtas
   *  repetem (S,T,Q,Q,S,S,D) e "S" sozinho nao diz o dia. Padrao: i18n. */
  fullLabels?: string[];
  disabled?: boolean;
}

export function DayPicker({ value, onChange, labels, fullLabels, disabled }: DayPickerProps) {
  const { t } = useTranslation();
  const full = fullLabels ?? t("parental.weekdaysFull").split(",");
  return (
    <View className="flex-row justify-between">
      {weekOrder(weekStartsOn()).map((i) => {
        const bit = 1 << i;
        const on = (value & bit) !== 0;
        return (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={full[i] ?? labels[i]}
            accessibilityState={{ selected: on, disabled: !!disabled }}
            disabled={disabled}
            // 40 visiveis + hitSlop = alvo de 44 dp sem estourar 7 colunas
            // dentro de um Card em tela de 360.
            hitSlop={2}
            onPress={() => onChange(value ^ bit)}
            className={`h-10 w-10 items-center justify-center rounded-full ${on ? "bg-brand-500" : "bg-surface-alt"} active:opacity-70`}
          >
            <Text variant="caption" className={on ? "text-white font-body-semibold" : "text-ink-muted"}>
              {labels[i]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
