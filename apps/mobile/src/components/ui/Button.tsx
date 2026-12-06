import type { ReactNode } from "react";
import { Pressable, ActivityIndicator, View, type PressableProps } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { cn } from "@/lib/cn";
import { Text } from "./Text";

type Variant = "primary" | "safe" | "danger" | "secondary" | "ghost";
type Size = "sm" | "md" | "lg";

const container: Record<Variant, string> = {
  primary: "bg-brand-500 active:bg-brand-600",
  // Texto branco precisa de 4.5:1: safe-500/danger-500 davam 2.6:1 e 3.9:1.
  // safe-700 (5.9:1) e danger-600 (5.4:1) mantem a mesma familia de cor.
  safe: "bg-safe-700 active:bg-safe-800",
  danger: "bg-danger-600 active:bg-danger-700",
  secondary: "bg-surface border border-border active:bg-surface-alt",
  ghost: "bg-transparent active:bg-surface-alt",
};

const labelColor: Record<Variant, "inverse" | "default" | "brand"> = {
  primary: "inverse",
  safe: "inverse",
  danger: "inverse",
  secondary: "default",
  ghost: "brand",
};

const sizing: Record<Size, string> = {
  sm: "h-11 px-4 rounded-md", // 44pt min touch target
  md: "h-12 px-5 rounded-lg",
  lg: "h-14 px-6 rounded-xl",
};

const iconSize: Record<Size, number> = { sm: 16, md: 18, lg: 20 };
const iconColorHex: Record<Variant, string> = {
  primary: "#FFFFFF",
  safe: "#FFFFFF",
  danger: "#FFFFFF",
  secondary: "#0B1F33",
  ghost: "#1875BE",
};

export interface ButtonProps extends Omit<PressableProps, "children"> {
  label: string;
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Custom leading element (e.g. a multicolor brand logo). Takes precedence
   *  over `icon` when both are set. */
  leading?: ReactNode;
  fullWidth?: boolean;
  className?: string;
}

export function Button({
  label,
  variant = "primary",
  size = "md",
  loading = false,
  icon,
  leading,
  fullWidth = true,
  disabled,
  className,
  ...props
}: ButtonProps) {
  const isDisabled = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      // Explicit, always-on label: while `loading` is true the visible
      // <Text> below is swapped for a bare ActivityIndicator, so a screen
      // reader has nothing left in the accessible subtree to compose a label
      // from and falls back to announcing `accessibilityState.busy` itself
      // ("busy") instead of what the button does — reported in the field on
      // the Pausar/Retomar remote-control button, but it affects every
      // Button in the app whenever `loading` is true. Setting the label
      // directly keeps it stable ("Pausar"/"Retomar"/etc.) in both states.
      accessibilityLabel={props.accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!isDisabled, busy: loading }}
      disabled={isDisabled}
      className={cn(
        "flex-row items-center justify-center gap-2",
        sizing[size],
        container[variant],
        fullWidth ? "w-full" : "self-start",
        isDisabled && "opacity-50",
        className,
      )}
      {...props}
    >
      {loading ? (
        <ActivityIndicator color={iconColorHex[variant]} />
      ) : (
        <View className="min-w-0 shrink flex-row items-center gap-2">
          {leading ? (
            leading
          ) : icon ? (
            <Ionicons
              name={icon}
              size={iconSize[size]}
              color={iconColorHex[variant]}
            />
          ) : null}
          <Text
            variant="body-strong"
            color={labelColor[variant]}
            numberOfLines={1}
            className="shrink text-center"
          >
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
