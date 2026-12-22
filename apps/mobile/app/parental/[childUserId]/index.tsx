import { useEffect, useState } from "react";
import { View, ActivityIndicator, Pressable, Modal, TextInput, Alert, ScrollView, useWindowDimensions } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useDeleteChildAccount } from "@/features/privacy/queries";
import { ApiError } from "@/services/api/client";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ScreenContainer, ScreenHeader, Card, Text, Toggle, ListItem, Button, Badge, DayPicker } from "@/components/ui";
import { useEmptyText } from "@/components/useEmptyText";
import { colors } from "@/theme";
import {
  useChildren,
  useAppRules,
  usePolicy,
  useUpsertPolicy,
  useRemoteAction,
  useChildTasks,
  useChildTaskScore,
  useCreateTask,
  useDeleteTask,
  usePendingCompletions,
  useDecideCompletion,
} from "@/features/parental/queries";
import { TASK_TEMPLATES } from "@/features/parental/taskTemplates";
import {
  ALL_DAYS,
  WEEKDAYS_MON_FRI,
  daysToIndexes,
  describeRecurrence,
  repeatPayload,
  type RepeatMode,
} from "@/features/parental/taskRecurrence";
import { TaskScoreCard } from "@/features/parental/TaskScoreCard";
import { useKeyboardHeight } from "@/lib/useKeyboardHeight";
import { PendingRequestsCard } from "@/features/parental/PendingRequestsCard";
import { protectionKey, PROTECTION_TONE, type ProtectionTone } from "@/features/parental/protectionState";
import { confirmDelete } from "@/lib/confirmDelete";
import { confirmSensitive } from "@/services/auth/confirmSensitive";
import { capabilities } from "@/lib/platformCapabilities";
import { useMemberPlatforms } from "@/features/devices/queries";
import { IosChildNotice, IosGuardianNotice } from "@/features/devices/IosNotices";
import { refreshOfflineKey } from "@/features/parental/offlineUnlock";

const STEP = 15;

// Presets for a task's screen-time reward. Deliberately its OWN constant —
// NOT reused from STEP (the daily-limit adjustment step) even though both are
// currently 15, so that changing one doesn't silently change the other.
const TASK_REWARD_OPTIONS = [10, 15, 30, 60];

// Faixa de estado da protecao: fundo claro + texto/icone escuros (>= 4.5:1).
const BAND: Record<ProtectionTone, { wrap: string; icon: keyof typeof Ionicons.glyphMap; iconColor: string; text: string }> = {
  safe: { wrap: "bg-safe-50 border-safe-500/30", icon: "shield-checkmark", iconColor: colors.safe[700], text: "text-safe-700" },
  warning: { wrap: "bg-warning-100 border-warning-500/30", icon: "alert-circle", iconColor: colors.warning[700], text: "text-warning-700" },
  danger: { wrap: "bg-danger-50 border-danger-500/30", icon: "shield-outline", iconColor: colors.danger[600], text: "text-danger-600" },
};

export default function ChildDetailScreen() {
  const { t, i18n } = useTranslation();
  const emptyText = useEmptyText();
  const { childUserId } = useLocalSearchParams<{ childUserId: string }>();
  const { data: policy, isLoading } = usePolicy(childUserId);
  const upsert = useUpsertPolicy(childUserId);
  const { data: children = [] } = useChildren();
  const { data: appRules = [] } = useAppRules(childUserId);
  const child = children.find((c) => c.userId === childUserId);
  // O celular desta crianca e um iPhone? Sem bloqueio nem limite la -- ver IosChildNotice.
  const childPlatform = useMemberPlatforms().get(childUserId);
  const remote = useRemoteAction(childUserId);
  const deleteChild = useDeleteChildAccount();
  const queryClient = useQueryClient();
  const { data: tasks = [] } = useChildTasks(childUserId);
  const { data: taskScore } = useChildTaskScore(childUserId);
  const createTask = useCreateTask(childUserId);
  const deleteTask = useDeleteTask(childUserId);
  // Task completions awaiting this guardian's approval, across all their
  // children — filtered down to this one below. Same endpoint/hook the
  // dedicated approvals screen (app/parental/index.tsx) uses, so a decision
  // made here shows up there too (and vice versa) via the shared cache key.
  const { data: pendingCompletions = [] } = usePendingCompletions();
  const decideCompletion = useDecideCompletion();
  const [taskOpen, setTaskOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskReward, setTaskReward] = useState(TASK_REWARD_OPTIONS[1]);
  // Modelo pronto escolhido (so para destacar o chip; titulo e minutos seguem editaveis).
  const [templateId, setTemplateId] = useState<string | null>(null);
  // Repeticao da tarefa: uma vez / todo dia / dias escolhidos (bitmask seg..dom).
  const [taskRepeat, setTaskRepeat] = useState<RepeatMode>("once");
  const [taskDays, setTaskDays] = useState(WEEKDAYS_MON_FRI);
  const { height: windowHeight } = useWindowDimensions();
  // O Modal do Android nao encolhe com o teclado: reserva o espaco dele.
  const keyboardHeight = useKeyboardHeight(taskOpen);
  const [pausePickerOpen, setPausePickerOpen] = useState(false);

  useEffect(() => {
    if (taskOpen) {
      setTaskTitle("");
      setTaskReward(TASK_REWARD_OPTIONS[1]);
      setTemplateId(null);
      setTaskRepeat("once");
      setTaskDays(WEEKDAYS_MON_FRI);
    }
  }, [taskOpen]);

  // Kids360-style timed pause: minutes → auto-lifts; null → until Resume.
  const PAUSE_OPTIONS: { minutes: number | null; labelKey: string }[] = [
    { minutes: 30, labelKey: "parental.remote.pause30m" },
    { minutes: 60, labelKey: "parental.remote.pause1h" },
    { minutes: 120, labelKey: "parental.remote.pause2h" },
    { minutes: null, labelKey: "parental.remote.pauseIndefinite" },
  ];
  function startPause(minutes: number | null) {
    setPausePickerOpen(false);
    remote.mutate({ action: "Pause", ...(minutes ? { durationMinutes: minutes } : {}) });
  }

  async function saveLimit(next: { limit?: number; enabled?: boolean }) {
    if (!policy) return;
    // DESLIGAR a protecao exige a autenticacao do responsavel. Ligar e ajustar
    // o limite nao — so a acao que remove protecao. Sem isto, a crianca que
    // pegar o telefone do pai desbloqueado desliga tudo com um toque.
    if (next.enabled === false && !(await confirmSensitive(t("parental.confirmDisable")))) {
      return;
    }
    upsert.mutate({
      dailyScreenTimeLimitMinutes: Math.max(STEP, next.limit ?? policy.dailyScreenTimeLimitMinutes),
      isEnabled: next.enabled ?? policy.isEnabled,
    });
  }

  // Limite de entretenimento (Jogos + Video + Social somados). null = sem limite;
  // "-" no menor passo volta para "sem limite", "+" a partir dele comeca em 30 min.
  function saveEntertainment(next: number | null) {
    if (!policy) return;
    upsert.mutate({
      dailyScreenTimeLimitMinutes: policy.dailyScreenTimeLimitMinutes,
      isEnabled: policy.isEnabled,
      entertainmentDailyLimitMinutes: next,
    });
  }
  const entLimit = policy?.entertainmentDailyLimitMinutes ?? null;

  // 180 min -> "3 h", 90 -> "1 h 30 min", 45 -> "45 min".
  function formatLimit(min: number): string {
    if (min < 60) return t("parental.minutes", { n: min });
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m === 0 ? t("parental.duration.h", { h }) : t("parental.duration.hm", { h, m });
  }

  function applyTemplate(id: string) {
    const tpl = TASK_TEMPLATES.find((x) => x.id === id);
    if (!tpl) return;
    setTemplateId(id);
    setTaskTitle(t(`tasks.templates.${id}`));
    setTaskReward(tpl.rewardMinutes);
    const rec = describeRecurrence({ isRecurring: tpl.recurringDays !== undefined, recurringDays: tpl.recurringDays ?? 0 });
    setTaskRepeat(rec.mode);
    if (rec.mode === "days") setTaskDays(rec.days);
  }

  // "Todo dia" / "Seg, qua, sex" para a lista de tarefas.
  function repeatLabel(task: { isRecurring: boolean; recurringDays: number }): string | null {
    const rec = describeRecurrence(task);
    if (rec.mode === "once") return null;
    if (rec.mode === "daily") return t("parental.taskRepeat.daily");
    const names = t("parental.weekdaysShort").split(",");
    return daysToIndexes(rec.days).map((i) => names[i]).join(", ");
  }

  const repeatInvalid = taskRepeat === "days" && (taskDays & ALL_DAYS) === 0;

  async function handleCreateTask() {
    if (!taskTitle.trim() || repeatInvalid) return;
    try {
      await createTask.mutateAsync({
        title: taskTitle.trim(),
        rewardMinutes: taskReward,
        ...repeatPayload(taskRepeat, taskDays),
      });
      setTaskOpen(false);
    } catch {
      /* keep modal open */
    }
  }

  const cid = childUserId as string;
  // Keeps the offline-release key cached while online, so the code screen
  // still works later when this phone (or the whole infra) has no internet.
  useEffect(() => {
    if (capabilities.guardianEnforcementControls && cid) void refreshOfflineKey(cid);
  }, [cid]);
  const childName = child?.fullName ?? "";

  // Duas barreiras antes de apagar tudo: o aviso com o que se perde e o
  // step-up de autenticacao (a crianca com o celular do responsavel na mao nao
  // pode apagar a propria conta e, com ela, a protecao).
  function handleDeleteChild() {
    Alert.alert(
      t("parental.deleteChild.confirmTitle", { name: childName }),
      t("parental.deleteChild.confirmBody", { name: childName }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("parental.deleteChild.confirmAction"),
          style: "destructive",
          onPress: async () => {
            if (!(await confirmSensitive(t("parental.deleteChild.authPrompt", { name: childName })))) return;
            try {
              await deleteChild.mutateAsync(cid);
              await queryClient.invalidateQueries({ queryKey: ["parental"] });
              await queryClient.invalidateQueries({ queryKey: ["family"] });
              Alert.alert(t("parental.deleteChild.done", { name: childName }));
              router.back();
            } catch (e) {
              const code = e instanceof ApiError ? e.code : undefined;
              Alert.alert(
                code === "CHILD_IN_OTHER_FAMILIES"
                  ? t("parental.deleteChild.errorOtherFamilies", { name: childName })
                  : code === "NOT_A_CHILD_ACCOUNT"
                    ? t("parental.deleteChild.errorNotChild")
                    : t("common.genericError"),
              );
            }
          },
        },
      ],
    );
  }
  // So iPhone: a faixa "Protecao ativa / SEM protecao" vem do heartbeat do
  // Android e mentiria aqui -- o aviso do iPhone a substitui.
  const iosOnlyChild = !!childPlatform?.iosOnly;
  const pKey = child && !iosOnlyChild ? protectionKey(child) : null;
  const band = pKey ? BAND[PROTECTION_TONE[pKey]] : null;
  // Firewall: ate o responsavel liberar algo, o celular dela nao abre nada.
  const needsEssentials =
    capabilities.guardianEnforcementControls && appRules.length > 0 && !appRules.some((r) => r.isWhitelisted);
  // One pending completion per task, keyed by the task it's for — lets the
  // list below flag a task that's waiting on approval instead of looking
  // exactly like one nobody has touched yet.
  const pendingCompletionByTask = new Map(
    pendingCompletions.filter((c) => c.childUserId === cid).map((c) => [c.childTaskId, c] as const),
  );
  const links: { key: string; icon: keyof typeof Ionicons.glyphMap; href: string }[] = [
    { key: "apps", icon: "apps", href: `/parental/${cid}/apps` },
    { key: "schedules", icon: "time", href: `/parental/${cid}/schedules` },
    { key: "usage", icon: "stats-chart", href: `/parental/${cid}/usage` },
    { key: "websites", icon: "globe", href: `/parental/${cid}/websites` },
    { key: "offlineCode", icon: "key", href: `/parental/${cid}/offline-code` },
  ];

  return (
    <ScreenContainer>
      {/* O nome da crianca E o titulo: com dois filhos, "Tempo de tela" nao diz de quem e. */}
      <ScreenHeader title={childName || t("parental.policy.title")} subtitle={childName ? t("parental.policy.title") : undefined} onBack={() => router.back()} />

      {/* Estado REAL da protecao deste aparelho, vindo do heartbeat. */}
      {band && pKey ? (
        <View
          accessible
          accessibilityRole="summary"
          accessibilityLabel={`${t(`parental.guard.${pKey}.title`)}. ${t(`parental.guard.${pKey}.body`, { name: childName })}`}
          className={`mt-1 flex-row items-start gap-3 rounded-2xl border p-3 ${band.wrap}`}
        >
          <Ionicons name={band.icon} size={22} color={band.iconColor} />
          <View className="flex-1">
            <Text variant="label" className={`font-body-semibold ${band.text}`}>
              {t(`parental.guard.${pKey}.title`)}
            </Text>
            <Text variant="caption" color="muted" className="mt-0.5">
              {t(`parental.guard.${pKey}.body`, { name: childName })}
            </Text>
          </View>
        </View>
      ) : null}

      {childPlatform?.ios ? <IosChildNotice name={childName} className="mt-2" /> : null}
      {!capabilities.guardianEnforcementControls ? <IosGuardianNotice className="mt-2" /> : null}

      {needsEssentials ? (
        <Card className="mt-3 gap-3 border border-brand-500/30">
          <Text variant="title">{t("parental.essentials.cardTitle")}</Text>
          <Text variant="caption" color="muted">
            {t("parental.essentials.cardBody", { name: childName })}
          </Text>
          <Button
            label={t("parental.essentials.cardAction")}
            icon="apps"
            size="sm"
            onPress={() => router.navigate(`/parental/${cid}/essentials` as never)}
          />
        </Card>
      ) : null}

      {/* Pending approvals first — they're time-sensitive (the child is
          waiting right now), unlike the policy settings below. */}
      <PendingRequestsCard childUserId={cid} />

      {isLoading || !policy ? (
        <ActivityIndicator className="mt-10" color={colors.brand[500]} />
      ) : (
        <>
          {capabilities.guardianEnforcementControls ? (
          <Card className="mt-2 gap-4">
            <View className="flex-row items-center justify-between">
              <View className="flex-1 pr-3">
                <Text variant="title">{t("parental.policy.enabled")}</Text>
                <Text variant="caption" color="muted">
                  {t("parental.policy.enabledBody")}
                </Text>
              </View>
              <Toggle
                accessibilityLabel={t("parental.policy.enabled")}
                value={policy.isEnabled}
                onValueChange={(enabled) => saveLimit({ enabled })}
              />
            </View>

            <View className="h-px bg-border" />

            <View>
              <Text variant="title">{t("parental.policy.limit")}</Text>
              <View className="mt-2 flex-row items-center justify-between">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("parental.a11y.limitDown")}
                  disabled={upsert.isPending}
                  onPress={() => saveLimit({ limit: policy.dailyScreenTimeLimitMinutes - STEP })}
                  className="h-11 w-11 items-center justify-center rounded-2xl bg-surface-alt active:opacity-70"
                >
                  <Ionicons name="remove" size={22} color={colors.ink} />
                </Pressable>
                <Text variant="h2">{formatLimit(policy.dailyScreenTimeLimitMinutes)}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("parental.a11y.limitUp")}
                  disabled={upsert.isPending}
                  onPress={() => saveLimit({ limit: policy.dailyScreenTimeLimitMinutes + STEP })}
                  className="h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 active:opacity-70"
                >
                  <Ionicons name="add" size={22} color={colors.brand[500]} />
                </Pressable>
              </View>
            </View>

            <View className="h-px bg-border" />

            {/* Limite de entretenimento (jogos + video + social): aplicado no aparelho. */}
            <View>
              <Text variant="title">{t("parental.policy.entertainmentLimit")}</Text>
              <Text variant="caption" color="muted">
                {t("parental.policy.entertainmentBody")}
              </Text>
              <View className="mt-2 flex-row items-center justify-between">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("parental.a11y.entertainmentDown")}
                  disabled={upsert.isPending || entLimit == null}
                  onPress={() => saveEntertainment(entLimit != null && entLimit > STEP ? entLimit - STEP : null)}
                  className="h-11 w-11 items-center justify-center rounded-2xl bg-surface-alt active:opacity-70"
                >
                  <Ionicons name="remove" size={22} color={colors.ink} />
                </Pressable>
                <Text variant="h2">
                  {entLimit == null ? t("parental.policy.entertainmentNone") : formatLimit(entLimit)}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("parental.a11y.entertainmentUp")}
                  disabled={upsert.isPending}
                  onPress={() => saveEntertainment(entLimit == null ? 2 * STEP : entLimit + STEP)}
                  className="h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 active:opacity-70"
                >
                  <Ionicons name="add" size={22} color={colors.brand[500]} />
                </Pressable>
              </View>
            </View>

            <View className="h-px bg-border" />

            {/* Remote pause/resume (pause optionally timed — auto-lifts) */}
            <View className="flex-row items-center justify-between">
              <View className="flex-1 pr-3">
                <Text variant="title">{t("parental.remote.title")}</Text>
                <Text variant="caption" color="muted">
                  {policy.isRemotelyPaused
                    ? policy.pausedUntil
                      ? t("parental.remote.pausedUntil", {
                          time: new Date(policy.pausedUntil).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit", hour12: false }),
                        })
                      : t("parental.remote.paused")
                    : t("parental.remote.active")}
                </Text>
              </View>
              {policy.isRemotelyPaused ? (
                <Button
                  label={t("parental.remote.resume")}
                  size="sm"
                  fullWidth={false}
                  icon="play"
                  loading={remote.isPending}
                  onPress={() => remote.mutate({ action: "Resume" })}
                />
              ) : (
                <Button
                  label={t("parental.remote.pause")}
                  size="sm"
                  variant="danger"
                  fullWidth={false}
                  icon="pause"
                  loading={remote.isPending}
                  onPress={() => setPausePickerOpen(true)}
                />
              )}
            </View>
          </Card>
          ) : null}

          {/* Sub-screens (limites/apps/horarios/uso/sites: so onde ha enforcement) */}
          {capabilities.guardianEnforcementControls ? (
          <Card padded={false} className="mt-4 px-4">
            {links.map((l, i) => (
              <View key={l.key}>
                {i > 0 ? <View className="h-px bg-border" /> : null}
                <ListItem
                  icon={l.icon}
                  iconTone="brand"
                  title={t(`parental.menu.${l.key}`)}
                  showChevron
                  onPress={() => router.navigate(l.href as never)}
                />
              </View>
            ))}
          </Card>
          ) : null}

          {/* Tasks */}
          <View className="mt-6 flex-row items-center justify-between">
            <Text variant="h2">{t("parental.tasks")}</Text>
            <Pressable accessibilityRole="button" onPress={() => setTaskOpen(true)} hitSlop={12} className="min-h-[44px] justify-center">
              <Text variant="label" color="brand">
                {t("parental.tasksAdd")}
              </Text>
            </Pressable>
          </View>

          {taskScore ? <TaskScoreCard score={taskScore} className="mt-3" /> : null}

          {tasks.length === 0 ? (
            <Card className="mt-3">
              <Text variant="body" color="muted">
                {emptyText("parental.tasksEmpty")}
              </Text>
            </Card>
          ) : (
            <Card padded={false} className="mt-3 px-4">
              {tasks.map((task, i) => {
                const completion = pendingCompletionByTask.get(task.id);
                return (
                  <View key={task.id}>
                    {i > 0 ? <View className="h-px bg-border" /> : null}
                    <ListItem
                      icon="checkbox"
                      iconTone={completion ? "warning" : "safe"}
                      title={task.title}
                      subtitle={[t("parental.taskReward", { n: task.rewardMinutes }), repeatLabel(task)]
                        .filter(Boolean)
                        .join(" · ")}
                      trailing={
                        completion ? (
                          <View className="items-end gap-1.5">
                            <Badge label={t("parental.taskPendingApproval")} tone="warning" />
                            <View className="flex-row items-center gap-2">
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={t("common.reject")}
                                disabled={decideCompletion.isPending}
                                onPress={() => decideCompletion.mutate({ completionId: completion.id, approve: false })}
                                className="h-11 w-11 items-center justify-center rounded-full bg-surface-alt active:opacity-70"
                              >
                                <Ionicons name="close" size={20} color={colors.danger[600]} />
                              </Pressable>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={t("common.approve")}
                                disabled={decideCompletion.isPending}
                                onPress={() => decideCompletion.mutate({ completionId: completion.id, approve: true })}
                                className="h-11 w-11 items-center justify-center rounded-full bg-safe-50 active:opacity-70"
                              >
                                <Ionicons name="checkmark" size={20} color={colors.safe[700]} />
                              </Pressable>
                            </View>
                          </View>
                        ) : (
                          <View className="flex-row items-center gap-2">
                            {!task.isActive ? <Badge label={t("parental.inactive")} tone="neutral" /> : null}
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={t("common.delete")}
                              onPress={() => confirmDelete(task.title, () => deleteTask.mutate(task.id))}
                              className="h-11 w-11 items-center justify-center rounded-full bg-surface-alt active:opacity-70"
                            >
                              <Ionicons name="trash" size={18} color={colors.danger[600]} />
                            </Pressable>
                          </View>
                        )
                      }
                    />
                    {completion?.childNote ? (
                      <Text variant="caption" color="muted" className="-mt-1 mb-3 italic">
                        {t("parental.pendingNote", { note: completion.childNote })}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </Card>
          )}

          {/* Zona de perigo (K4): o responsavel exclui a conta da crianca. Ultima
              coisa da tela de proposito -- longe dos controles do dia a dia. */}
          <Text variant="label" color="muted" className="mt-8">
            {t("parental.deleteChild.section", { name: childName })}
          </Text>
          <Card className="mt-3 gap-3">
            <Text variant="caption" color="muted">
              {t("parental.deleteChild.hint")}
            </Text>
            <Button
              label={t("parental.deleteChild.button", { name: childName })}
              variant="danger"
              loading={deleteChild.isPending}
              onPress={handleDeleteChild}
            />
          </Card>
        </>
      )}

      {/* Task creation: title + reward preset. A custom modal (not the shared
          InputModal, which only takes one free-text field) so the guardian
          picks a reward chip instead of every task defaulting to the same
          fixed value. */}
      <Modal visible={taskOpen} transparent animationType="fade" onRequestClose={() => setTaskOpen(false)}>
        <Pressable
          className="flex-1 items-center justify-center bg-black/40 px-6"
          style={{ paddingBottom: keyboardHeight }}
          onPress={() => (createTask.isPending ? undefined : setTaskOpen(false))}
        >
          <Pressable className="w-full" onPress={() => {}}>
            <Card className="gap-3" style={{ maxHeight: windowHeight * 0.88 - keyboardHeight }}>
             <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
              <Text variant="title">{t("parental.taskCreate.title")}</Text>
              <Text variant="caption" color="muted">
                {t("parental.taskCreate.subtitle")}
              </Text>

              <Text variant="label" color="muted">
                {t("tasks.templates.label")}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <View className="flex-row gap-2">
                  {TASK_TEMPLATES.map((tpl) => {
                    const on = templateId === tpl.id;
                    return (
                      <Pressable
                        key={tpl.id}
                        accessibilityRole="button"
                        accessibilityLabel={t("tasks.templates.a11y", {
                          title: t(`tasks.templates.${tpl.id}`),
                          min: tpl.rewardMinutes,
                        })}
                        accessibilityState={{ selected: on }}
                        disabled={createTask.isPending}
                        onPress={() => applyTemplate(tpl.id)}
                        className={`min-h-[44px] flex-row items-center gap-2 rounded-full border px-4 active:opacity-70 ${
                          on ? "border-brand-500 bg-brand-50" : "border-border bg-surface"
                        }`}
                      >
                        <Ionicons name={tpl.icon} size={18} color={on ? colors.brand[600] : colors["ink-muted"]} />
                        <Text variant="label" color={on ? "brand" : "default"}>
                          {t(`tasks.templates.${tpl.id}`)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>

              <View className="h-12 justify-center rounded-lg border border-border bg-surface px-3">
                <TextInput
                  className="font-body text-base text-ink"
                  placeholderTextColor={colors["ink-subtle"]}
                  placeholder={t("parental.taskCreate.placeholder")}
                  value={taskTitle}
                  onChangeText={(v) => {
                    setTaskTitle(v);
                    if (templateId && v !== t(`tasks.templates.${templateId}`)) setTemplateId(null);
                  }}
                  autoCapitalize="sentences"
                  editable={!createTask.isPending}
                  returnKeyType="done"
                />
              </View>

              <Text variant="label" color="muted" className="mt-1">
                {t("parental.taskCreate.rewardLabel")}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {TASK_REWARD_OPTIONS.map((min) => (
                  <Pressable
                    key={min}
                    accessibilityRole="button"
                    accessibilityState={{ selected: taskReward === min }}
                    disabled={createTask.isPending}
                    onPress={() => setTaskReward(min)}
                    className={`rounded-full border px-4 py-2 active:opacity-70 ${
                      taskReward === min ? "border-brand-500 bg-brand-50" : "border-border bg-surface"
                    }`}
                  >
                    <Text variant="label" color={taskReward === min ? "brand" : "default"}>
                      {t("parental.minutes", { n: min })}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text variant="label" color="muted" className="mt-1">
                {t("parental.taskCreate.repeatLabel")}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {(["once", "daily", "days"] as const).map((mode) => (
                  <Pressable
                    key={mode}
                    accessibilityRole="button"
                    accessibilityState={{ selected: taskRepeat === mode }}
                    disabled={createTask.isPending}
                    onPress={() => setTaskRepeat(mode)}
                    className={`rounded-full border px-4 py-2 active:opacity-70 ${
                      taskRepeat === mode ? "border-brand-500 bg-brand-50" : "border-border bg-surface"
                    }`}
                  >
                    <Text variant="label" color={taskRepeat === mode ? "brand" : "default"}>
                      {t(`parental.taskRepeat.${mode}`)}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {taskRepeat === "days" ? (
                <>
                  <DayPicker
                    value={taskDays}
                    onChange={setTaskDays}
                    labels={t("parental.weekdays").split(",")}
                    disabled={createTask.isPending}
                  />
                  {repeatInvalid ? (
                    <Text variant="caption" color="danger">
                      {t("parental.taskRepeat.pickDay")}
                    </Text>
                  ) : null}
                </>
              ) : null}

              <Button
                label={t("parental.tasksAdd")}
                loading={createTask.isPending}
                disabled={!taskTitle.trim() || repeatInvalid}
                onPress={handleCreateTask}
                className="mt-2"
              />
              <Button
                label={t("common.cancel")}
                variant="ghost"
                disabled={createTask.isPending}
                onPress={() => setTaskOpen(false)}
              />
             </ScrollView>
            </Card>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Pause duration picker */}
      <Modal visible={pausePickerOpen} transparent animationType="fade" onRequestClose={() => setPausePickerOpen(false)}>
        <Pressable className="flex-1 items-center justify-center bg-black/40 px-6" onPress={() => setPausePickerOpen(false)}>
          <Pressable className="w-full" onPress={() => {}}>
            <Card className="gap-3">
              <Text variant="title">{t("parental.remote.pausePickerTitle")}</Text>
              <Text variant="caption" color="muted">
                {t("parental.remote.pausePickerSubtitle")}
              </Text>
              {PAUSE_OPTIONS.map((o) => (
                <Button
                  key={o.labelKey}
                  label={t(o.labelKey)}
                  variant={o.minutes ? "secondary" : "danger"}
                  onPress={() => startPause(o.minutes)}
                />
              ))}
            </Card>
          </Pressable>
        </Pressable>
      </Modal>
    </ScreenContainer>
  );
}
