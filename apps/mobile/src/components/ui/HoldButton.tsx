import { useCallback, useState } from "react";
import { Pressable, View, Platform } from "react-native";
import Svg, { Circle } from "react-native-svg";
import Animated, {
  useSharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  withTiming,
  withRepeat,
  withSequence,
  cancelAnimation,
  runOnJS,
  useReducedMotion,
  Easing,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/theme";
import { Text } from "./Text";
import { TypeScaleProvider } from "./typeScale";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const SIZE = 220;
const STROKE = 12;
const R = (SIZE - STROKE) / 2;
const CIRC = 2 * Math.PI * R;

function haptic(kind: "start" | "success", silent: boolean) {
  if (silent || Platform.OS === "web") return;
  // Lazily required so web never bundles a native-only call path.
  const Haptics = require("expo-haptics");
  if (kind === "start") {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  } else {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }
}

export interface HoldButtonProps {
  onActivate: () => void;
  holdMs?: number;
  idleLabel: string;
  holdingLabel: string;
  activatedLabel: string;
  hint?: string;
  activated?: boolean;
  /** Suppress the press/success haptics. The SOS button passes this: on
   *  Android expo-haptics drives the vibrator, which is audible against a hard
   *  surface, and a duress alert must not announce itself on the victim's own
   *  phone. Every other HoldButton keeps the feedback. */
  silent?: boolean;
  /** O botao vive num fundo escuro (a aba SOS e "night")? Define a cor da
   *  dica. Padrao true, que e onde ele sempre morou; telas claras passam false. */
  onDark?: boolean;
}

export function HoldButton({
  onActivate,
  holdMs = 1500,
  idleLabel,
  holdingLabel,
  activatedLabel,
  hint,
  activated = false,
  silent = false,
  onDark = true,
}: HoldButtonProps) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(0);
  const pulse = useSharedValue(1);
  const [holding, setHolding] = useState(false);

  const finish = useCallback(() => {
    setHolding(false);
    haptic("success", silent);
    onActivate();
  }, [onActivate, silent]);

  const onPressIn = useCallback(() => {
    setHolding(true);
    haptic("start", silent);
    if (!reduced) {
      pulse.value = withRepeat(
        withSequence(
          withTiming(1.06, { duration: 500 }),
          withTiming(1, { duration: 500 }),
        ),
        -1,
        true,
      );
    }
    progress.value = withTiming(
      1,
      { duration: holdMs, easing: Easing.linear },
      (done) => {
        if (done) runOnJS(finish)();
      },
    );
  }, [finish, holdMs, pulse, progress, reduced, silent]);

  const onPressOut = useCallback(() => {
    setHolding(false);
    cancelAnimation(progress);
    cancelAnimation(pulse);
    pulse.value = withTiming(1, { duration: 150 });
    progress.value = withTiming(0, { duration: 250 });
  }, [progress, pulse]);

  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: CIRC * (1 - progress.value),
  }));

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));

  const label = activated ? activatedLabel : holding ? holdingLabel : idleLabel;

  // Segurar e um gesto dificil para leitor de tela (toque duplo e SEGURE). Uma
  // acao de acessibilidade explicita aciona na hora: escolhe-la no menu do
  // TalkBack ja e deliberado -- nao ha toque acidental a evitar.
  const a11yActions = [{ name: "activate", label: idleLabel }];
  const onA11yAction = (e: { nativeEvent: { actionName: string } }) => {
    if (e.nativeEvent.actionName === "activate" && !activated) finish();
  };

  return (
    <View className="items-center gap-4">
      <Animated.View style={pulseStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={activated ? activatedLabel : idleLabel}
          accessibilityHint={hint}
          accessibilityActions={a11yActions}
          onAccessibilityAction={onA11yAction}
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          style={{ width: SIZE, height: SIZE }}
          className="items-center justify-center"
        >
          {/* Progress ring */}
          <Svg
            width={SIZE}
            height={SIZE}
            style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}
          >
            <Circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={R}
              stroke={colors.danger[100]}
              strokeWidth={STROKE}
              fill="none"
            />
            <AnimatedCircle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={R}
              stroke={colors.danger[500]}
              strokeWidth={STROKE}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={CIRC}
              animatedProps={ringProps}
            />
          </Svg>

          {/* Core */}
          <View
            className="items-center justify-center rounded-full bg-danger-500"
            style={{ width: SIZE - 48, height: SIZE - 48 }}
          >
            <Ionicons name="warning" size={56} color="#FFFFFF" />
            {/* O rotulo cabe num circulo de 172 px: fica na escala padrao mesmo
                dentro de uma tela em escala idoso. */}
            <TypeScaleProvider scale="default">
              <Text
                variant="title"
                color="inverse"
                className="mt-1 px-7 text-center uppercase tracking-wide"
              >
                {label}
              </Text>
            </TypeScaleProvider>
          </View>
        </Pressable>
      </Animated.View>

      {hint ? (
        <Text
          variant="caption"
          color={onDark ? "inverse" : "muted"}
          className={onDark ? "text-center opacity-80" : "text-center"}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  );
}
