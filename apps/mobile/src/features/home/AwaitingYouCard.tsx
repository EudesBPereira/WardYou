import { Alert, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Button, Card, Text, Avatar, Badge } from "@/components/ui";
import {
  useChildren,
  usePendingExtraTime,
  usePendingCompletions,
  useDecideExtraTime,
  useDecideCompletion,
} from "@/features/parental/queries";

/**
 * "Aguardando voce": pedidos de tempo extra e tarefas concluidas pelas
 * criancas, direto na home do responsavel, com o NOME da crianca. Antes ficavam
 * a dois toques daqui, e na lista agregada a linha nem dizia de quem era.
 * O push desses pedidos abre esta tela. Renderiza nada se nao ha nada pendente.
 */
export function AwaitingYouCard() {
  const { t } = useTranslation();
  const { data: children = [] } = useChildren();
  const { data: extraTime = [] } = usePendingExtraTime();
  const { data: completions = [] } = usePendingCompletions();
  const decideExtra = useDecideExtraTime();
  const decideCompletion = useDecideCompletion();

  const total = extraTime.length + completions.length;
  if (total === 0) return null;

  const childOf = (userId: string) => children.find((c) => c.userId === userId);
  const fail = () => Alert.alert(t("home.awaiting.title", { count: total }), t("common.genericError"));

  return (
    <Card className="mt-2 gap-4 border border-warning/40">
      <View className="flex-row items-center gap-2">
        <Text variant="title" className="flex-1">
          {t("home.awaiting.title", { count: total })}
        </Text>
        <Badge label={String(total)} tone="warning" />
      </View>

      {extraTime.map((r) => {
        const child = childOf(r.childUserId);
        const name = child?.fullName ?? t("home.awaiting.aChild");
        return (
          <View key={`x-${r.id}`} className="gap-2">
            <View className="flex-row items-center gap-3">
              <Avatar name={name} uri={child?.avatarUrl ?? null} />
              <View className="flex-1">
                <Text variant="body-strong">{t("home.awaiting.extraTime", { name, n: r.requestedMinutes })}</Text>
              </View>
            </View>
            <View className="flex-row gap-2">
              <Button
                label={t("common.approve")}
                size="md"
                fullWidth={false}
                className="flex-1"
                loading={decideExtra.isPending}
                onPress={() => decideExtra.mutate({ requestId: r.id, approve: true }, { onError: fail })}
              />
              <Button
                label={t("home.awaiting.decline")}
                size="md"
                variant="secondary"
                fullWidth={false}
                className="flex-1"
                disabled={decideExtra.isPending}
                onPress={() => decideExtra.mutate({ requestId: r.id, approve: false }, { onError: fail })}
              />
            </View>
          </View>
        );
      })}

      {completions.map((c) => {
        const child = childOf(c.childUserId);
        const name = child?.fullName ?? t("home.awaiting.aChild");
        return (
          <View key={`c-${c.id}`} className="gap-2">
            <View className="flex-row items-center gap-3">
              <Avatar name={name} uri={child?.avatarUrl ?? null} />
              <View className="flex-1">
                <Text variant="body-strong">{t("home.awaiting.task", { name, task: c.title })}</Text>
                <Text variant="caption" color="muted">
                  {t("home.awaiting.taskReward", { n: c.rewardMinutes })}
                </Text>
                {c.childNote ? (
                  <Text variant="caption" color="muted" className="italic">
                    {`“${c.childNote}”`}
                  </Text>
                ) : null}
              </View>
            </View>
            <View className="flex-row gap-2">
              <Button
                label={t("common.approve")}
                size="md"
                fullWidth={false}
                className="flex-1"
                loading={decideCompletion.isPending}
                onPress={() => decideCompletion.mutate({ completionId: c.id, approve: true }, { onError: fail })}
              />
              <Button
                label={t("home.awaiting.decline")}
                size="md"
                variant="secondary"
                fullWidth={false}
                className="flex-1"
                disabled={decideCompletion.isPending}
                onPress={() => decideCompletion.mutate({ completionId: c.id, approve: false }, { onError: fail })}
              />
            </View>
          </View>
        );
      })}
    </Card>
  );
}
