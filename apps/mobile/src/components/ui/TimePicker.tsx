import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { clockLabel } from "@/lib/formatTime";
import { usesHour12 } from "@/lib/deviceRegion";
import { hourText } from "@/lib/regional";
import { Text } from "./Text";
import { Button } from "./Button";

/** "HH:mm" -> [h, m]; devolve null se nao for um horario valido. */
export function parseTime(value: string | undefined | null): [number, number] | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((value ?? "").trim());
  return m ? [Number(m[1]), Number(m[2])] : null;
}

export function formatTime(h: number, m: number): string {
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTE_STEP = 5;

function Cell({
  label,
  a11yLabel,
  selected,
  small,
  onPress,
}: {
  label: string;
  a11yLabel: string;
  selected: boolean;
  /** "12 AM" nao cabe no tamanho normal. */
  small?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ selected }}
      onPress={onPress}
      // 44 dp de altura; 6 colunas de largura flexivel (>= 44 em 360 dp).
      className={cn(
        "h-11 w-[15.3%] items-center justify-center rounded-xl active:opacity-70",
        selected ? "bg-brand-500" : "bg-surface-alt",
      )}
    >
      <Text variant={small ? "caption" : "body-strong"} numberOfLines={1} color={selected ? "inverse" : "default"}>
        {label}
      </Text>
    </Pressable>
  );
}

export interface TimePickerProps {
  /** "HH:mm" */
  value: string;
  onChange: (value: string) => void;
}

/**
 * Seletor de horario por toque, sem digitar: uma grade de horas (0-23) e uma
 * de minutos (de 5 em 5). Feito so com primitivas -- roda igual no Android e
 * na web e nao exige modulo nativo (@react-native-community/datetimepicker
 * nao esta instalado e adicionar dependencia nativa pede novo prebuild).
 * Se o valor atual tiver minuto fora do passo (ex.: 08:07), ele ganha a
 * propria celula, para nunca ser alterado sem o usuario tocar em nada.
 */
export function TimePicker({ value, onChange }: TimePickerProps) {
  const { t } = useTranslation();
  const [h, m] = parseTime(value) ?? [8, 0];
  const hour12 = usesHour12();

  const minutes = useMemo(() => {
    const base = Array.from({ length: 60 / MINUTE_STEP }, (_, i) => i * MINUTE_STEP);
    if (!base.includes(m)) base.push(m);
    return base.sort((a, b) => a - b);
  }, [m]);

  return (
    <View className="gap-3">
      <Text variant="label" color="muted">
        {t("parental.picker.hour")}
      </Text>
      <View className="flex-row flex-wrap gap-x-[1.6%] gap-y-2">
        {HOURS.map((hh) => (
          <Cell
            key={hh}
            label={hourText(hh, hour12)}
            small={hour12}
            a11yLabel={t("parental.picker.hourValue", { n: hourText(hh, hour12) })}
            selected={hh === h}
            onPress={() => onChange(formatTime(hh, m))}
          />
        ))}
      </View>
      <Text variant="label" color="muted">
        {t("parental.picker.minute")}
      </Text>
      <View className="flex-row flex-wrap gap-x-[1.6%] gap-y-2">
        {minutes.map((mm) => (
          <Cell
            key={mm}
            label={String(mm).padStart(2, "0")}
            a11yLabel={t("parental.picker.minuteValue", { n: mm })}
            selected={mm === m}
            onPress={() => onChange(formatTime(h, mm))}
          />
        ))}
      </View>
    </View>
  );
}

export interface TimePickerModalProps {
  visible: boolean;
  title: string;
  /** "HH:mm" inicial */
  value: string | undefined;
  confirmLabel: string;
  onConfirm: (value: string) => void;
  onClose: () => void;
}

/** Folha inferior com o TimePicker e Salvar/Cancelar. */
export function TimePickerModal({ visible, title, value, confirmLabel, onConfirm, onClose }: TimePickerModalProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(value ?? "08:00");

  useEffect(() => {
    if (visible) setDraft(parseTime(value) ? (value as string) : "08:00");
  }, [visible, value]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable className="flex-1 justify-end bg-overlay" onPress={onClose}>
        <Pressable
          className="rounded-t-3xl bg-surface px-5 pt-5"
          style={{ paddingBottom: insets.bottom + 24 }}
          onPress={() => {}}
        >
          <View className="mb-4 h-1 w-10 self-center rounded-full bg-border" />
          <View className="mb-4 flex-row items-baseline justify-between">
            <Text variant="h2">{title}</Text>
            <Text variant="h2" color="brand" accessibilityLabel={clockLabel(draft)}>
              {clockLabel(draft)}
            </Text>
          </View>
          <TimePicker value={draft} onChange={setDraft} />
          <View className="mt-5 gap-2">
            <Button label={confirmLabel} onPress={() => onConfirm(draft)} />
            <Button label={t("common.cancel")} variant="ghost" onPress={onClose} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
