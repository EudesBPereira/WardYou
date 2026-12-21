import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMocks } from "@/lib/env";
import { apiClient } from "@/services/api/client";

export interface ChildDto {
  memberId: string;
  userId: string;
  fullName: string;
  email: string | null;
  avatarUrl: string | null;
  role: "child" | "member";
  isConnected: boolean;
  lastSeenAt: string | null;
  /** Estado REAL da protecao no aparelho da crianca, vindo do heartbeat.
   *  A API ja mandava estes dois desde sempre (parentalService: hasUsageAccess
   *  / hasAccessibility) e o cliente os DESCARTAVA: a lista do responsavel
   *  mostrava apenas "Conectado", entao o pai nao tinha como saber que o
   *  enforcement estava desligado no telefone do filho. */
  hasUsageAccess: boolean;
  hasAccessibility: boolean;
}

export interface PolicyDto {
  id: string;
  childUserId: string;
  managedByUserId: string;
  dailyScreenTimeLimitMinutes: number;
  isEnabled: boolean;
  blockAppInstall: boolean;
  entertainmentDailyLimitMinutes: number | null;
  isRemotelyPaused: boolean;
  /** Set when the remote pause was created with a duration — auto-lifts then. */
  pausedUntil?: string | null;
  blockedWebsites: string[];
  /** "Bloquear conteudo adulto" (absent on an older API). */
  blockAdultContent?: boolean;
}

export interface ExtraTimeDto {
  id: string;
  childUserId: string;
  requestedMinutes: number;
  status: string;
  requestedAt: string;
}

export interface TaskDto {
  id: string;
  childUserId: string;
  title: string;
  description: string | null;
  category: string;
  rewardMinutes: number;
  /** Achado de QA 2026-09-11: faltava aqui (a API ja devolvia). Sem isto o
   *  cliente nao tem como distinguir "tarefa unica ja paga, nunca mais"
   *  de "tarefa recorrente, paga de novo amanha" -- ver isAlreadyCredited em
   *  app/(tabs)/tasks.tsx. */
  isRecurring: boolean;
  /** Bitmask de dias (bit0 = seg ... bit6 = dom; 127 = todos) -- a MESMA
   *  convencao de `daysOfWeek` dos horarios. So vale se `isRecurring`; 0 em uma
   *  recorrente legada significa "todo dia". */
  recurringDays: number;
  isActive: boolean;
  /** So em GET /tasks/my (visao da crianca): a tarefa vale hoje (dia local da
   *  familia)? Ausente em respostas antigas = vale. */
  isDueToday?: boolean;
  /** So em /tasks/my: proximo dia (0 = seg ... 6 = dom) em que volta a valer. */
  nextDueDay?: number | null;
}

/** Placar: "pontos" = minutos de verdade creditados por tarefas aprovadas. */
export interface TaskScoreDto {
  todayMinutes: number;
  weekMinutes: number;
  streakDays: number;
  bestStreakDays: number;
  doneToday: boolean;
}

export interface CompletionDto {
  id: string;
  childTaskId: string;
  childUserId: string;
  title: string;
  rewardMinutes: number;
  status: string;
  childNote: string | null;
  completedAt: string;
  /** Quando foi decidida (aprovada/recusada) — null enquanto pendente. Usado
   *  por isAlreadyCredited (tasks.tsx) para tarefas recorrentes: "aprovada
   *  hoje" vs "aprovada num dia anterior, pode enviar de novo". */
  reviewedAt: string | null;
}

const empty = async <T>(): Promise<T[]> => [];

export function useChildren() {
  return useQuery({
    queryKey: ["parental", "children"],
    queryFn: () => (useMocks ? empty<ChildDto>() : apiClient.get<ChildDto[]>("/api/v1/parental/children")),
  });
}

export function usePolicy(childUserId: string | undefined) {
  return useQuery({
    queryKey: ["parental", "policy", childUserId],
    enabled: !!childUserId && !useMocks,
    queryFn: () => apiClient.get<PolicyDto>(`/api/v1/parental/children/${childUserId}/policy`),
  });
}

export function useUpsertPolicy(childUserId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { tellFailure: true },
    // `entertainmentDailyLimitMinutes`: omitted = keep the stored value, null =
    // clear the limit (the server distinguishes the two).
    mutationFn: (input: {
      dailyScreenTimeLimitMinutes: number;
      isEnabled: boolean;
      entertainmentDailyLimitMinutes?: number | null;
    }) =>
      apiClient.put<PolicyDto>(`/api/v1/parental/children/${childUserId}/policy`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["parental", "policy", childUserId] }),
  });
}

// ── Pending requests for ONE child (extra time + app access) ──────────────
export interface AppAccessRequestDto {
  packageName: string;
  label: string;
  requestedAt: string;
}
export interface ChildRequestsDto {
  extraTime: ExtraTimeDto[];
  appAccess: AppAccessRequestDto[];
}

/** What this child is waiting on — drives the "Pendências" card on the
 *  guardian's screens. Polls modestly; realtime invalidates it on the spot. */
export function useChildRequests(childUserId: string | undefined) {
  return useQuery({
    queryKey: ["parental", "requests", childUserId],
    enabled: !!childUserId && !useMocks,
    refetchInterval: 60_000,
    queryFn: () => apiClient.get<ChildRequestsDto>(`/api/v1/parental/children/${childUserId}/requests`),
  });
}

/** Approve (optionally for N hours) or reject an app-access request. */
export function useDecideAppAccess(childUserId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { tellFailure: true },
    mutationFn: ({ packageName, approve, hours }: { packageName: string; approve: boolean; hours?: number }) =>
      apiClient.post(`/api/v1/parental/children/${childUserId}/requests/app-access`, {
        packageName,
        approve,
        ...(hours ? { hours } : {}),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["parental", "requests", childUserId] });
      qc.invalidateQueries({ queryKey: ["parental", "apps", childUserId] });
    },
  });
}

export function usePendingExtraTime() {
  return useQuery({
    queryKey: ["parental", "extra-time", "pending"],
    queryFn: () =>
      useMocks ? empty<ExtraTimeDto>() : apiClient.get<ExtraTimeDto[]>("/api/v1/parental/extra-time/pending"),
  });
}

/**
 * FIXED 2026-09-11 (achado de QA, aparelho POCO, conta Tatiane Silva): so
 * invalidava `["parental", "extra-time", "pending"]` -- a chave de
 * `usePendingExtraTime` (lista entre-filhos de app/parental/index.tsx), MAS
 * NAO a de `useChildRequests` (`["parental", "requests", childUserId]`), que
 * e a que `PendingRequestsCard` realmente le (unico consumidor de Aprovar/
 * Recusar dentro da tela de um filho especifico). Resultado: aprovar/recusar
 * ali SEMPRE funcionava no servidor (confirmado nos logs do QA -- primeiro
 * toque em "Aprovar" voltou 200, os dois seguintes 409 "ja respondido",
 * exatamente o esperado), mas a tela nunca sabia e continuava mostrando o
 * pedido como pendente ate o staleTime global de 30s (app/_layout.tsx)
 * expirar sozinho -- lido em campo como "o botao Aprovar nao funciona".
 * Usa o `childUserId` que a propria resposta do servidor devolve
 * (mapExtraTime inclui `childUserId`) em vez de exigi-lo como parametro --
 * este hook e chamado tanto de dentro de um filho (childUserId fixo) quanto
 * da lista entre-filhos (nenhum childUserId fixo em escopo).
 */
export function useDecideExtraTime() {
  const qc = useQueryClient();
  return useMutation({
    meta: { tellFailure: true },
    mutationFn: ({ requestId, approve }: { requestId: string; approve: boolean }) =>
      apiClient.put<ExtraTimeDto>(`/api/v1/parental/extra-time/${requestId}/${approve ? "approve" : "reject"}`),
    // onSettled, nao onSuccess: se outro responsavel ja decidiu, a API responde 409
    // e o item precisa SUMIR da lista -- senao o botao fica falhando para sempre.
    onSettled: () => qc.invalidateQueries({ queryKey: ["parental", "extra-time", "pending"] }),
    onSuccess: (updated) => {
      if (updated?.childUserId) {
        qc.invalidateQueries({ queryKey: ["parental", "requests", updated.childUserId] });
      }
    },
  });
}

export function usePendingCompletions() {
  return useQuery({
    queryKey: ["parental", "completions", "pending"],
    queryFn: () =>
      useMocks ? empty<CompletionDto>() : apiClient.get<CompletionDto[]>("/api/v1/parental/tasks/completions/pending"),
  });
}

export function useDecideCompletion() {
  const qc = useQueryClient();
  return useMutation({
    meta: { tellFailure: true },
    mutationFn: ({ completionId, approve }: { completionId: string; approve: boolean }) =>
      apiClient.put(`/api/v1/parental/tasks/completions/${completionId}/${approve ? "approve" : "reject"}`, {}),
    // onSettled: um 409 (outro responsavel ja revisou) tambem tira o item da lista.
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["parental", "completions", "pending"] });
      // Aprovar muda o placar da crianca (minutos de hoje/semana e sequencia).
      qc.invalidateQueries({ queryKey: ["parental", "tasks"] });
    },
  });
}

export function useChildTaskScore(childUserId: string | undefined) {
  return useQuery({
    queryKey: ["parental", "tasks", childUserId, "score"],
    enabled: !!childUserId && !useMocks,
    queryFn: () => apiClient.get<TaskScoreDto>(`/api/v1/parental/children/${childUserId}/tasks/score`),
  });
}

export function useChildTasks(childUserId: string | undefined) {
  return useQuery({
    queryKey: ["parental", "tasks", childUserId],
    enabled: !!childUserId && !useMocks,
    queryFn: () => apiClient.get<TaskDto[]>(`/api/v1/parental/children/${childUserId}/tasks`),
  });
}

export function useCreateTask(childUserId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      title: string;
      rewardMinutes: number;
      category?: string;
      isRecurring?: boolean;
      recurringDays?: number;
    }) =>
      apiClient.post<TaskDto>(`/api/v1/parental/children/${childUserId}/tasks`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["parental", "tasks", childUserId] }),
  });
}

export function useDeleteTask(childUserId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { tellFailure: true },
    mutationFn: (taskId: string) => apiClient.del(`/api/v1/parental/children/${childUserId}/tasks/${taskId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["parental", "tasks", childUserId] }),
  });
}

// ── Remote action ─────────────────────────────────────────────────────────
export function useRemoteAction(childUserId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { tellFailure: true },
    mutationFn: (input: { action: "Pause" | "Resume"; durationMinutes?: number }) =>
      apiClient.post<PolicyDto>(`/api/v1/parental/children/${childUserId}/remote-action`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["parental", "policy", childUserId] }),
  });
}

/** Kids360-style "liberar por N horas": one app usable for the next N hours
 *  without touching its permanent allow/block state. hours=0 clears it. */
export function useTemporaryAllow(childUserId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { tellFailure: true },
    mutationFn: (input: { appPackageName: string; hours: number }) =>
      apiClient.post<AppRuleDto>(
        `/api/v1/parental/children/${childUserId}/apps/${encodeURIComponent(input.appPackageName)}/temporary-allow`,
        { hours: input.hours },
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["parental", "apps", childUserId] }),
  });
}

// ── App rules ─────────────────────────────────────────────────────────────
export interface AppRuleDto {
  id: string;
  appPackageName: string;
  appDisplayName: string;
  isBlocked: boolean;
  dailyLimitMinutes: number | null;
  isEmergencyAllowed: boolean;
  isWhitelisted: boolean;
  appCategory: string;
  /** Temporary allow deadline (ISO) — usable until then even if not allowed. */
  allowedUntil?: string | null;
  /** False = device-reported install the guardian hasn't decided on yet. */
  configured?: boolean;
}

export function useAppRules(childUserId: string | undefined) {
  return useQuery({
    queryKey: ["parental", "apps", childUserId],
    enabled: !!childUserId && !useMocks,
    queryFn: () => apiClient.get<AppRuleDto[]>(`/api/v1/parental/children/${childUserId}/apps`),
  });
}

export interface AppRuleInput {
  appPackageName: string;
  appDisplayName?: string;
  isBlocked: boolean;
  isWhitelisted?: boolean;
  dailyLimitMinutes?: number | null;
  appCategory?: string;
}

export function useSaveAppRules(childUserId: string) {
  const qc = useQueryClient();
  const key = ["parental", "apps", childUserId];
  return useMutation({
    meta: { tellFailure: true },
    mutationFn: (rules: AppRuleInput[]) =>
      apiClient.put<AppRuleDto[]>(`/api/v1/parental/children/${childUserId}/apps/rules`, { rules }),
    // Optimistic: flip the cached rows instantly so a toggle feels like a
    // switch, not a 2s round trip (the PUT replaces the whole rule set, so
    // projecting the inputs onto the cache is exact, not a guess). Server
    // truth still lands via the settled invalidation; errors roll back.
    onMutate: async (rules) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<AppRuleDto[]>(key);
      if (previous) {
        const byPkg = new Map(rules.map((r) => [r.appPackageName.toLowerCase(), r]));
        const next: AppRuleDto[] = previous
          .filter((d) => byPkg.has(d.appPackageName.toLowerCase()))
          .map((d) => {
            const input = byPkg.get(d.appPackageName.toLowerCase())!;
            return {
              ...d,
              appDisplayName: input.appDisplayName ?? d.appDisplayName,
              isBlocked: input.isBlocked,
              isWhitelisted: input.isWhitelisted ?? false,
              dailyLimitMinutes: input.dailyLimitMinutes ?? null,
              appCategory: input.appCategory ?? d.appCategory,
              configured: true,
            };
          });
        for (const input of rules) {
          if (!previous.some((d) => d.appPackageName.toLowerCase() === input.appPackageName.toLowerCase())) {
            next.push({
              id: `optimistic-${input.appPackageName}`,
              appPackageName: input.appPackageName,
              appDisplayName: input.appDisplayName ?? input.appPackageName,
              isBlocked: input.isBlocked,
              isWhitelisted: input.isWhitelisted ?? false,
              dailyLimitMinutes: input.dailyLimitMinutes ?? null,
              isEmergencyAllowed: false,
              appCategory: input.appCategory ?? "Other",
              allowedUntil: null,
              configured: true,
            });
          }
        }
        qc.setQueryData(key, next);
      }
      return { previous };
    },
    onError: (_err, _rules, ctx) => {
      if (ctx?.previous) qc.setQueryData(key, ctx.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
}

// ── Sleep schedule ────────────────────────────────────────────────────────
export interface SleepDto {
  id: string | null;
  isEnabled: boolean;
  startTime: string;
  endTime: string;
  daysOfWeek: number;
}

export function useSleepSchedule(childUserId: string | undefined) {
  return useQuery({
    queryKey: ["parental", "sleep", childUserId],
    enabled: !!childUserId && !useMocks,
    queryFn: () => apiClient.get<SleepDto>(`/api/v1/parental/children/${childUserId}/sleep-schedule`),
  });
}

export function useSaveSleepSchedule(childUserId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { tellFailure: true },
    mutationFn: (input: Omit<SleepDto, "id">) =>
      apiClient.put<SleepDto>(`/api/v1/parental/children/${childUserId}/sleep-schedule`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["parental", "sleep", childUserId] }),
  });
}

// ── Block schedules ───────────────────────────────────────────────────────
export interface BlockDto {
  id: string;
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

export function useBlockSchedules(childUserId: string | undefined) {
  return useQuery({
    queryKey: ["parental", "blocks", childUserId],
    enabled: !!childUserId && !useMocks,
    queryFn: () => apiClient.get<BlockDto[]>(`/api/v1/parental/children/${childUserId}/block-schedules`),
  });
}

export function useSaveBlockSchedule(childUserId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { tellFailure: true },
    mutationFn: ({ id, ...input }: Omit<BlockDto, "id"> & { id?: string }) =>
      id
        ? apiClient.put<BlockDto>(`/api/v1/parental/children/${childUserId}/block-schedules/${id}`, input)
        : apiClient.post<BlockDto>(`/api/v1/parental/children/${childUserId}/block-schedules`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["parental", "blocks", childUserId] }),
  });
}

export function useDeleteBlockSchedule(childUserId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { tellFailure: true },
    mutationFn: (id: string) =>
      apiClient.del(`/api/v1/parental/children/${childUserId}/block-schedules/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["parental", "blocks", childUserId] }),
  });
}

// ── Usage overview ────────────────────────────────────────────────────────
export interface UsageOverviewDto {
  todayMinutes: number;
  windowTotalMinutes: number;
  dailyAverageMinutes: number;
  days: { date: string; totalMinutes: number }[];
  topApps: { appPackageName: string; appDisplayName: string; totalMinutes: number }[];
}

export function useUsageOverview(childUserId: string | undefined, days = 7) {
  return useQuery({
    queryKey: ["parental", "usage", childUserId, days],
    enabled: !!childUserId && !useMocks,
    queryFn: () =>
      apiClient.get<UsageOverviewDto>(`/api/v1/parental/children/${childUserId}/usage-summary/overview?days=${days}`),
  });
}

/** Uso de UM dia por app (endpoint ja existente `usage-summary`; sem `date`
 *  a API devolve o dia de hoje). Alimenta o "12 min hoje" ao lado de cada app
 *  na tela de regras de apps. */
export interface DailyUsageDto {
  childUserId: string;
  usageDate: string;
  totalMinutes: number;
  items: { appPackageName: string; appDisplayName: string; usedMinutes: number }[];
}

export function useDailyUsage(childUserId: string | undefined) {
  return useQuery({
    queryKey: ["parental", "usage", childUserId, "today"],
    enabled: !!childUserId && !useMocks,
    queryFn: () => apiClient.get<DailyUsageDto>(`/api/v1/parental/children/${childUserId}/usage-summary`),
  });
}

// ── Blocked websites (part of policy) ─────────────────────────────────────
export function useSaveBlockedWebsites(childUserId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { tellFailure: true },
    // blockAdultContent omitted = the API keeps the stored switch.
    mutationFn: (body: { domains: string[]; blockAdultContent?: boolean }) =>
      apiClient.put<PolicyDto>(`/api/v1/parental/children/${childUserId}/blocked-websites`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["parental", "policy", childUserId] }),
  });
}
