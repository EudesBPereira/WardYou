import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { cn } from "@/lib/cn";

export interface CheckboxProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Conteudo ao lado da caixa (normalmente um <Text>). Links dentro dele
   *  recebem o proprio toque; tocar no resto alterna a caixa. */
  children: ReactNode;
  accessibilityLabel?: string;
  disabled?: boolean;
  className?: string;
}

/** Caixa de aceite. Nunca nasce marcada: quem usa controla `checked`. */
export function Checkbox({ checked, onChange, children, accessibilityLabel, disabled, className }: CheckboxProps) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled: !!disabled }}
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      className={cn("flex-row items-start gap-3 active:opacity-80", className)}
    >
      <View
        className={cn(
          "mt-0.5 h-6 w-6 items-center justify-center rounded-md border-2",
          checked ? "border-brand-500 bg-brand-500" : "border-ink-subtle bg-surface",
        )}
      >
        {checked ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}
      </View>
      <View className="flex-1">{children}</View>
    </Pressable>
  );
}
