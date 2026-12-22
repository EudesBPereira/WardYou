import { useState } from "react";
import { View, ActivityIndicator, Pressable, TextInput, Alert } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ScreenContainer, ScreenHeader, Card, Text, ListItem, Button, Badge, DayPicker, TimePickerModal } from "@/components/ui";
import { useEmptyText } from "@/components/useEmptyText";
import { confirmDelete } from "@/lib/confirmDelete";
import { dateLocale } from "@/lib/dateLocale";
import { colors } from "@/theme";
import { ApiError } from "@/services/api/client";
import {
  useMedications,
  useSaveMedications,
  useCheckInStatus,
  useCheckInHistory,
  useAdherence,
  useElders,
  type MedicationDto,
  type MedicationInput,
} from "@/features/elder/queries";
import { isDoseLate, isForToday } from "@/features/elder/medLogic";

const ALL_DAYS = 0b0111_1111;

interface Form {
  index: number | null; // null = new
  name: string;
  dosage: string;
  times: string[];
  daysOfWeek: number;
}

const blankForm: Form = { index: null, name: "", dosage: "", times: [], daysOfWeek: ALL_DAYS };

export default function ElderDetailScreen() {
  const { t, i18n } = useTranslation();
  const emptyText = useEmptyText();
  const { elderUserId } = useLocalSearchParams<{ elderUserId: string }>();
  const cid = elderUserId as string;
  const dayLabels = t("parental.weekdays").split(",");
  const { data: meds = [], isLoading, error: medsError } = useMedications(elderUserId);
  const { data: checkIn } = useCheckInStatus(elderUserId);
  const { data: history = [] } = useCheckInHistory(elderUserId);
  const { data: adherence = [] } = useAdherence(elderUserId);
  const { data: elders = [] } = useElders();
  const save = useSaveMedications(cid);
  // D6/L6: sem o aceite de saude do PROPRIO idoso a API responde 403
  // ELDER_CONSENT_REQUIRED -- mostrar "aguardando o aceite de <nome>" em vez de erro generico.
  const elderName = elders.find((e) => e.userId === elderUserId)?.fullName ?? "";
  const isAwaitingConsent = (e: unknown) => e instanceof ApiError && e.code === "ELDER_CONSENT_REQUIRED";
  const awaitingConsent = isAwaitingConsent(medsError);
  const onSaveError = (e: unknown) =>
    Alert.alert(
      t("elder.medications"),
      isAwaitingConsent(e) ? t("elderConsent.awaiting", { name: elderName }) : t("common.genericError"),
    );
  const [form, setForm] = useState<Form | null>(null);
  const [pickingTime, setPickingTime] = useState(false);

  const elderInfo = elders.find((e) => e.userId === elderUserId);
  const lastSeen = elderInfo?.lastSeenAt
    ? new Date(elderInfo.lastSeenAt).toLocaleString(dateLocale(i18n.language), {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : null;

  const lastCheckIn = checkIn?.lastCheckInAt
    ? new Date(checkIn.lastCheckInAt).toLocaleString(dateLocale(i18n.language), {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : null;

  // Today's expected doses vs confirmed ones ("tomei") — quick adherence view.
  const dosesToday = meds
    .filter((m) => m.isActive && isForToday(m.daysOfWeek, new Date()))
    .flatMap((m) =>
      m.times.map((time) => ({
        key: `${m.id}-${time}`,
        label: `${time} ${m.name}`,
        time,
        createdAt: m.createdAt,
        taken: adherence.some((a) => a.medicationId === m.id && a.time === time),
      })),
    )
    .map((d) => ({ ...d, late: isDoseLate(d.time, d.taken, new Date(), d.createdAt) }))
    .sort((a, b) => a.label.localeCompare(b.label));

  // One entry per day, newest first (a day may have several check-ins).
  // Achado de QA 2026-09-11: `[]` (locale do SO) em vez do idioma do app —
  // ver formatDateTime em src/lib/formatTime.ts para o caso mais grave.
  const historyDays = [
    ...new Set(history.map((h) => new Date(h).toLocaleDateString(dateLocale(i18n.language), { day: "2-digit", month: "2-digit" }))),
  ];

  const toInput = (m: MedicationDto): MedicationInput => ({ id: m.id, name: m.name, dosage: m.dosage ?? undefined, times: m.times, daysOfWeek: m.daysOfWeek });

  function openNew() {
    setForm({ ...blankForm });
  }
  function openEdit(m: MedicationDto, index: number) {
    setForm({ index, name: m.name, dosage: m.dosage ?? "", times: [...m.times], daysOfWeek: m.daysOfWeek });
  }
  // O horario vem do seletor por toque (sempre "HH:mm" valido) -- antes era
  // digitado e um formato errado so mostrava um alerta "HH:mm".
  function addTime(v: string) {
    setPickingTime(false);
    if (!form || form.times.includes(v)) return;
    setForm({ ...form, times: [...form.times, v].sort() });
  }
  function submit() {
    if (!form || !form.name.trim()) return;
    const entry: MedicationInput = {
      id: form.index === null ? undefined : meds[form.index]?.id,
      name: form.name.trim(),
      dosage: form.dosage.trim() || undefined,
      times: form.times,
      daysOfWeek: form.daysOfWeek,
    };
    const list = meds.map(toInput);
    if (form.index === null) list.push(entry);
    else list[form.index] = entry;
    save.mutate(list, {
      onSuccess: () => setForm(null),
      onError: onSaveError,
    });
  }
  function remove(index: number) {
    save.mutate(meds.filter((_, i) => i !== index).map(toInput), {
      onError: onSaveError,
    });
  }

  const inputClass = "rounded-2xl bg-surface-alt px-4 py-3 text-ink font-body";

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t("elder.medications")}
        subtitle={[elderName, t("elder.med.subtitle")].filter(Boolean).join(" · ")}
        onBack={() => router.back()}
        action={
          form ? undefined : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.add")}
              onPress={openNew}
              className="h-11 w-11 items-center justify-center rounded-full bg-brand-50 active:opacity-70"
            >
              <Ionicons name="add" size={22} color={colors.brand[600]} />
            </Pressable>
          )
        }
      />

      {/* Daily check-in status */}
      {!form ? (
        <Card
          className={`mt-2 flex-row items-center gap-3 ${checkIn?.checkedInToday ? "border border-safe-500/30" : "border border-warning-500/30"}`}
        >
          <View
            className={`h-11 w-11 items-center justify-center rounded-2xl ${checkIn?.checkedInToday ? "bg-safe-50" : "bg-warning-100"}`}
          >
            <Ionicons
              name={checkIn?.checkedInToday ? "checkmark-circle" : "time-outline"}
              size={22}
              color={checkIn?.checkedInToday ? colors.safe[600] : colors.warning[700]}
            />
          </View>
          <View className="flex-1">
            <Text variant="title">
              {checkIn?.checkedInToday ? t("elder.checkIn.doneToday") : t("elder.checkIn.notYetToday")}
            </Text>
            <Text variant="caption" color="muted">
              {lastCheckIn ? t("elder.checkIn.lastAt", { time: lastCheckIn }) : t("elder.checkIn.never")}
            </Text>
          </View>
        </Card>
      ) : null}

      {/* Device presence: battery + last seen (data was always in the DTO —
          now finally visible to the caregiver). */}
      {!form && elderInfo ? (
        <Card className="mt-2 flex-row items-center gap-3">
          <View className="h-11 w-11 items-center justify-center rounded-2xl bg-brand-50">
            <Ionicons
              name={
                elderInfo.batteryLevel != null && elderInfo.batteryLevel <= 20
                  ? "battery-dead"
                  : "phone-portrait-outline"
              }
              size={22}
              color={
                elderInfo.batteryLevel != null && elderInfo.batteryLevel <= 20
                  ? colors.danger[500]
                  : colors.brand[500]
              }
            />
          </View>
          <View className="flex-1">
            <Text variant="title">
              {elderInfo.batteryLevel != null
                ? t("elder.device.battery", { pct: elderInfo.batteryLevel })
                : t("elder.device.noBattery")}
            </Text>
            <Text variant="caption" color="muted">
              {lastSeen ? t("elder.device.lastSeen", { time: lastSeen }) : t("elder.device.neverSeen")}
            </Text>
          </View>
        </Card>
      ) : null}

      {/* Today's medication adherence */}
      {!form && dosesToday.length > 0 ? (
        <Card className="mt-2 gap-2">
          <Text variant="title">{t("elder.adherence.title")}</Text>
          <View className="flex-row flex-wrap gap-2">
            {dosesToday.map((d) => (
              <View
                key={d.key}
                className={`flex-row items-center gap-1 rounded-full px-3 py-1.5 ${d.taken ? "bg-safe-50" : d.late ? "bg-danger-50" : "bg-surface-alt"}`}
              >
                <Ionicons
                  name={d.taken ? "checkmark-circle" : d.late ? "alert-circle" : "ellipse-outline"}
                  size={14}
                  color={d.taken ? colors.safe[600] : d.late ? colors.danger[500] : colors["ink-subtle"]}
                />
                <Text variant="caption" color={d.taken ? "safe" : d.late ? "danger" : "muted"}>
                  {d.late ? `${d.label} · ${t("elderHome.medLate")}` : d.label}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {/* Check-in history (last 7 days) */}
      {!form && historyDays.length > 0 ? (
        <Card className="mt-2 gap-2">
          <Text variant="title">{t("elder.checkIn.historyTitle")}</Text>
          <View className="flex-row flex-wrap gap-2">
            {historyDays.map((d) => (
              <View key={d} className="flex-row items-center gap-1 rounded-full bg-safe-50 px-3 py-1.5">
                <Ionicons name="checkmark" size={13} color={colors.safe[600]} />
                <Text variant="caption" color="safe">
                  {d}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {/* Editor */}
      {form ? (
        <Card className="mt-2 gap-3">
          <Text variant="title">{form.index === null ? t("elder.med.new") : t("elder.med.edit")}</Text>
          <TextInput
            className={inputClass}
            placeholder={t("elder.namePlaceholder")}
            placeholderTextColor={colors["ink-subtle"]}
            value={form.name}
            onChangeText={(v) => setForm({ ...form, name: v })}
          />
          <TextInput
            className={inputClass}
            placeholder={t("elder.med.dosage")}
            placeholderTextColor={colors["ink-subtle"]}
            value={form.dosage}
            onChangeText={(v) => setForm({ ...form, dosage: v })}
          />

          {/* Times */}
          <Text variant="label" color="muted">
            {t("elder.med.times")}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {form.times.map((tm) => (
              <Pressable
                key={tm}
                accessibilityRole="button"
                accessibilityLabel={t("elder.removeTime", { time: tm })}
                hitSlop={8}
                className="min-h-[44px] justify-center"
                onPress={() => setForm({ ...form, times: form.times.filter((x) => x !== tm) })}
              >
                <Badge label={`${tm}  ✕`} tone="brand" />
              </Pressable>
            ))}
            {form.times.length === 0 ? (
              <Text variant="caption" color="subtle">
                {t("elder.med.noTimesYet")}
              </Text>
            ) : null}
          </View>
          <Button label={t("elder.addTimeButton")} icon="time-outline" variant="secondary" size="sm" onPress={() => setPickingTime(true)} />

          {/* Days */}
          <Text variant="label" color="muted">
            {t("elder.med.days")}
          </Text>
          <DayPicker value={form.daysOfWeek} labels={dayLabels} onChange={(d) => setForm({ ...form, daysOfWeek: d })} />

          <View className="mt-1 flex-row gap-3">
            <Button label={t("common.cancel")} variant="secondary" fullWidth={false} className="flex-1" onPress={() => setForm(null)} />
            <Button label={t("common.save")} fullWidth={false} className="flex-1" loading={save.isPending} disabled={!form.name.trim() || form.times.length === 0 || form.daysOfWeek === 0} onPress={submit} />
          </View>
        </Card>
      ) : awaitingConsent ? (
        <Card className="mt-2 items-center gap-2 py-8">
          <Ionicons name="hourglass-outline" size={28} color={colors.warning[700]} />
          <Text variant="body" color="muted" className="text-center">
            {t("elderConsent.awaiting", { name: elderName })}
          </Text>
        </Card>
      ) : isLoading ? (
        <ActivityIndicator className="mt-10" color={colors.brand[500]} />
      ) : meds.length === 0 ? (
        <Card className="mt-2 items-center gap-2 py-8">
          <Ionicons name="medkit-outline" size={28} color={colors["ink-subtle"]} />
          <Text variant="body" color="muted">
            {emptyText("elder.noMeds")}
          </Text>
        </Card>
      ) : (
        <Card padded={false} className="mt-2 px-4">
          {meds.map((m, i) => (
            <View key={m.id}>
              {i > 0 ? <View className="h-px bg-border" /> : null}
              <ListItem
                icon="medkit"
                iconTone="brand"
                title={m.dosage ? `${m.name} · ${m.dosage}` : m.name}
                subtitle={m.times.join(" · ") || t("elder.noTimes")}
                onPress={() => openEdit(m, i)}
                trailing={
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("common.delete")}
                    onPress={() => confirmDelete(m.name, () => remove(i), t("elder.removeMedBody"))}
                    className="h-11 w-11 items-center justify-center rounded-full bg-surface-alt active:opacity-70"
                  >
                    <Ionicons name="trash" size={18} color={colors.danger[600]} />
                  </Pressable>
                }
              />
            </View>
          ))}
        </Card>
      )}

      <TimePickerModal
        visible={pickingTime}
        title={t("elder.pickTimeTitle")}
        value={undefined}
        confirmLabel={t("elder.med.addTime")}
        onConfirm={addTime}
        onClose={() => setPickingTime(false)}
      />
    </ScreenContainer>
  );
}
