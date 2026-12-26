import { LoadingState } from "@/components/LoadingState";
import { clockLabel } from "@/lib/formatTime";
import { useState } from "react";
import { View, Pressable, TextInput } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import {
  ScreenContainer,
  ScreenHeader,
  Card,
  Text,
  Toggle,
  ListItem,
  DayPicker,
  Button,
  TimePickerModal,
} from "@/components/ui";
import { useEmptyText } from "@/components/useEmptyText";
import { colors } from "@/theme";
import {
  useSleepSchedule,
  useSaveSleepSchedule,
  useBlockSchedules,
  useSaveBlockSchedule,
  useDeleteBlockSchedule,
  type BlockDto,
  type SleepDto,
} from "@/features/parental/queries";
import { confirmDelete } from "@/lib/confirmDelete";
import { RequireCapability } from "@/components/RequireCapability";
import { capabilities } from "@/lib/platformCapabilities";

const ALL_DAYS = 0b0111_1111;

/** Rascunho do editor de bloqueio: novo (sem id) ou um existente sendo editado. */
interface BlockDraft {
  id?: string;
  name: string;
  isEnabled: boolean;
  startTime: string;
  endTime: string;
  daysOfWeek: number;
  blockAll: boolean;
  blockGames: boolean;
  blockSocial: boolean;
  blockVideo: boolean;
}

const NEW_BLOCK: BlockDraft = {
  name: "",
  isEnabled: true,
  startTime: "08:00",
  endTime: "12:00",
  daysOfWeek: ALL_DAYS,
  blockAll: true,
  blockGames: false,
  blockSocial: false,
  blockVideo: false,
};

/** Qual horario esta sendo escolhido no seletor (e para que). */
type PickerTarget = "sleepStart" | "sleepEnd" | "blockStart" | "blockEnd";

function SchedulesScreenImpl() {
  const { t } = useTranslation();
  const emptyText = useEmptyText();
  const { childUserId } = useLocalSearchParams<{ childUserId: string }>();
  const cid = childUserId as string;
  const dayLabels = t("parental.weekdays").split(",");

  const { data: sleep, isLoading, refetch } = useSleepSchedule(childUserId);
  const saveSleep = useSaveSleepSchedule(cid);
  const { data: blocks = [] } = useBlockSchedules(childUserId);
  const saveBlock = useSaveBlockSchedule(cid);
  const deleteBlock = useDeleteBlockSchedule(cid);

  const [picker, setPicker] = useState<PickerTarget | null>(null);
  const [draft, setDraft] = useState<BlockDraft | null>(null);

  function patchSleep(patch: Partial<Omit<SleepDto, "id">>) {
    if (!sleep) return;
    saveSleep.mutate({
      isEnabled: patch.isEnabled ?? sleep.isEnabled,
      startTime: patch.startTime ?? sleep.startTime,
      endTime: patch.endTime ?? sleep.endTime,
      daysOfWeek: patch.daysOfWeek ?? sleep.daysOfWeek,
    });
  }

  function confirmTime(value: string) {
    if (picker === "sleepStart") patchSleep({ startTime: value });
    else if (picker === "sleepEnd") patchSleep({ endTime: value });
    else if (picker === "blockStart") setDraft((d) => (d ? { ...d, startTime: value } : d));
    else if (picker === "blockEnd") setDraft((d) => (d ? { ...d, endTime: value } : d));
    setPicker(null);
  }

  const pickerValue =
    picker === "sleepStart"
      ? sleep?.startTime
      : picker === "sleepEnd"
        ? sleep?.endTime
        : picker === "blockStart"
          ? draft?.startTime
          : draft?.endTime;

  function openEdit(b: BlockDto) {
    setDraft({ ...b });
  }

  // O que impede de salvar, dito ao usuario em vez de o botao morrer calado.
  const draftError = !draft
    ? null
    : draft.startTime === draft.endTime
      ? t("parental.editor.sameTime")
      : draft.daysOfWeek === 0
        ? t("parental.editor.noDays")
        : null;

  function saveDraft() {
    if (!draft || !draft.name.trim() || draftError) return;
    saveBlock.mutate(
      { ...draft, name: draft.name.trim() },
      { onSuccess: () => setDraft(null) },
    );
  }

  return (
    <ScreenContainer>
      <ScreenHeader title={t("parental.menu.schedules")} subtitle={t("parental.schedules.subtitle")} onBack={() => router.back()} />

      {!sleep ? (
        <LoadingState failed={!isLoading} onRetry={() => void refetch()} />
      ) : (
        <>
          {/* Sleep schedule */}
          <Text variant="label" color="muted" className="mb-1 mt-2">
            {t("parental.schedules.sleep")}
          </Text>
          <Card className="gap-4">
            <View className="flex-row items-center justify-between">
              <View className="flex-1 pr-3">
                <Text variant="title">{t("parental.schedules.sleepEnabled")}</Text>
                <Text variant="caption" color="muted">
                  {t("parental.schedules.sleepBody")}
                </Text>
              </View>
              <Toggle
                accessibilityLabel={t("parental.schedules.sleepEnabled")}
                value={sleep.isEnabled}
                onValueChange={(v) => patchSleep({ isEnabled: v })}
              />
            </View>
            <View className="flex-row gap-3">
              <TimeCard
                label={t("parental.schedules.from")}
                time={sleep.startTime}
                a11y={t("parental.editor.timeCard", { label: t("parental.schedules.from"), time: clockLabel(sleep.startTime) })}
                onPress={() => setPicker("sleepStart")}
              />
              <TimeCard
                label={t("parental.schedules.to")}
                time={sleep.endTime}
                a11y={t("parental.editor.timeCard", { label: t("parental.schedules.to"), time: clockLabel(sleep.endTime) })}
                onPress={() => setPicker("sleepEnd")}
              />
            </View>
            <DayPicker value={sleep.daysOfWeek} labels={dayLabels} disabled={saveSleep.isPending} onChange={(d) => patchSleep({ daysOfWeek: d })} />
          </Card>

          {/* Block schedules */}
          <View className="mt-6 flex-row items-center justify-between">
            <Text variant="h2">{t("parental.schedules.blocks")}</Text>
            {draft ? null : (
              <Pressable
                accessibilityRole="button"
                onPress={() => setDraft({ ...NEW_BLOCK })}
                hitSlop={12}
                className="min-h-[44px] justify-center"
              >
                <Text variant="label" color="brand">
                  {t("parental.schedules.addBlock")}
                </Text>
              </Pressable>
            )}
          </View>

          {/* Editor: cria E edita. Antes um bloqueio nascia fixo 08:00-12:00 e a
              linha nao abria editor -- o horario nunca mais podia ser mudado. */}
          {draft ? (
            <Card className="mt-3 gap-4">
              <View>
                <Text variant="title">{draft.id ? t("parental.editor.edit") : t("parental.editor.new")}</Text>
                <Text variant="caption" color="muted">
                  {t("parental.editor.hint")}
                </Text>
              </View>
              <View className="h-12 justify-center rounded-lg border border-border bg-surface px-3">
                <TextInput
                  accessibilityLabel={t("parental.editor.name")}
                  className="font-body text-base text-ink"
                  placeholderTextColor={colors["ink-subtle"]}
                  placeholder={t("parental.schedules.blockName")}
                  value={draft.name}
                  onChangeText={(v) => setDraft({ ...draft, name: v })}
                  autoCapitalize="sentences"
                  editable={!saveBlock.isPending}
                  returnKeyType="done"
                />
              </View>
              <View className="flex-row gap-3">
                <TimeCard
                  label={t("parental.schedules.from")}
                  time={draft.startTime}
                  a11y={t("parental.editor.timeCard", { label: t("parental.schedules.from"), time: clockLabel(draft.startTime) })}
                  onPress={() => setPicker("blockStart")}
                />
                <TimeCard
                  label={t("parental.schedules.to")}
                  time={draft.endTime}
                  a11y={t("parental.editor.timeCard", { label: t("parental.schedules.to"), time: clockLabel(draft.endTime) })}
                  onPress={() => setPicker("blockEnd")}
                />
              </View>
              <View className="gap-2">
                <Text variant="label" color="muted">
                  {t("parental.editor.days")}
                </Text>
                <DayPicker value={draft.daysOfWeek} labels={dayLabels} onChange={(d) => setDraft({ ...draft, daysOfWeek: d })} />
              </View>
              {draftError ? (
                <Text variant="caption" color="danger" accessibilityLiveRegion="polite">
                  {draftError}
                </Text>
              ) : null}
              <View className="flex-row gap-3">
                <Button label={t("common.cancel")} variant="secondary" className="flex-1" fullWidth={false} disabled={saveBlock.isPending} onPress={() => setDraft(null)} />
                <Button
                  label={t("common.save")}
                  className="flex-1"
                  fullWidth={false}
                  loading={saveBlock.isPending}
                  disabled={!draft.name.trim() || !!draftError}
                  onPress={saveDraft}
                />
              </View>
            </Card>
          ) : null}

          {blocks.length === 0 && !draft ? (
            <Card className="mt-3">
              <Text variant="body" color="muted">
                {emptyText("parental.schedules.blocksEmpty")}
              </Text>
            </Card>
          ) : blocks.length > 0 ? (
            <Card padded={false} className="mt-3 px-4">
              {blocks.map((b, i) => (
                <View key={b.id}>
                  {i > 0 ? <View className="h-px bg-border" /> : null}
                  <ListItem
                    icon="lock-closed"
                    iconTone="warning"
                    title={b.name}
                    subtitle={`${clockLabel(b.startTime)}–${clockLabel(b.endTime)}`}
                    onPress={() => openEdit(b)}
                    trailing={
                      <View className="flex-row items-center gap-2">
                        <Toggle
                          value={b.isEnabled}
                          onValueChange={(v) => saveBlock.mutate({ ...b, isEnabled: v })}
                        />
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t("common.delete")}
                          onPress={() => confirmDelete(b.name, () => deleteBlock.mutate(b.id))}
                          hitSlop={4}
                          className="h-9 w-9 items-center justify-center rounded-full bg-surface-alt active:opacity-70"
                        >
                          <Ionicons name="trash" size={16} color={colors.danger[600]} />
                        </Pressable>
                      </View>
                    }
                  />
                </View>
              ))}
            </Card>
          ) : null}
        </>
      )}

      <TimePickerModal
        visible={picker !== null}
        title={picker === "sleepStart" || picker === "blockStart" ? t("parental.schedules.from") : t("parental.schedules.to")}
        value={pickerValue}
        confirmLabel={t("common.save")}
        onConfirm={confirmTime}
        onClose={() => setPicker(null)}
      />
    </ScreenContainer>
  );
}

/** Cartao grande de horario (Inicio/Fim): toca e abre o seletor, sem digitar. */
function TimeCard({ label, time, a11y, onPress }: { label: string; time: string; a11y: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      className="min-h-[64px] flex-1 rounded-2xl bg-surface-alt p-3 active:opacity-70"
    >
      <Text variant="caption" color="muted">
        {label}
      </Text>
      <Text variant="h2">{clockLabel(time)}</Text>
    </Pressable>
  );
}

/** Rota so existe onde ha enforcement (nao no iPhone) -- ver lib/platformCapabilities.ts. */
export default function SchedulesScreen() {
  return (
    <RequireCapability enabled={capabilities.guardianEnforcementControls} redirectTo="/parental">
      <SchedulesScreenImpl />
    </RequireCapability>
  );
}
