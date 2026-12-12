import { useEffect, useMemo, useRef, useState } from "react";
import { View, ActivityIndicator, Pressable, Alert } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ScreenContainer, ScreenHeader, Card, Text, Button } from "@/components/ui";
import { colors } from "@/theme";
import {
  useChildren,
  useAppRules,
  useSaveAppRules,
  type AppRuleDto,
  type AppRuleInput,
} from "@/features/parental/queries";
import { essentialGroup, type EssentialGroup } from "@/features/parental/essentialApps";
import { RequireCapability } from "@/components/RequireCapability";
import { capabilities } from "@/lib/platformCapabilities";

const GROUP_ICON: Record<EssentialGroup, keyof typeof Ionicons.glyphMap> = {
  phone: "call",
  messages: "chatbubbles",
  school: "school",
  maps: "map",
  camera: "camera",
};

function toInput(r: AppRuleDto, isWhitelisted: boolean): AppRuleInput {
  return {
    appPackageName: r.appPackageName,
    appDisplayName: r.appDisplayName,
    isBlocked: r.isBlocked,
    isWhitelisted,
    dailyLimitMinutes: r.dailyLimitMinutes,
    appCategory: r.appCategory,
  };
}

/**
 * "O que {nome} pode usar desde ja?" -- liberacao guiada dos apps essenciais.
 *
 * O modelo e firewall/default-deny: assim que o responsavel aprova a crianca,
 * o celular dela bloqueia TUDO que nao estiver liberado. Sem esta tela, a
 * primeira experiencia da crianca e um aparelho inutilizado. A lista vem dos
 * apps que o aparelho reportou; os reconhecidos (telefone, mensagens, escola,
 * mapas, camera) vem pre-marcados. O responsavel marca, desmarca e confirma --
 * nada e liberado sem o toque dele em "Liberar".
 */
function EssentialsScreenImpl() {
  const { t } = useTranslation();
  const { childUserId } = useLocalSearchParams<{ childUserId: string }>();
  const { data: children = [] } = useChildren();
  const { data: rules = [], isLoading } = useAppRules(childUserId);
  const save = useSaveAppRules(childUserId as string);
  const name = children.find((c) => c.userId === childUserId)?.fullName ?? "";

  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Pre-marca UMA vez, quando a lista chega -- refetches nao podem desfazer o
  // que o responsavel ja desmarcou.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || rules.length === 0) return;
    seeded.current = true;
    setSelected(
      new Set(rules.filter((r) => r.isWhitelisted || essentialGroup(r) !== null).map((r) => r.appPackageName)),
    );
  }, [rules]);

  const { suggested, others } = useMemo(() => {
    const byName = (a: AppRuleDto, b: AppRuleDto) => a.appDisplayName.localeCompare(b.appDisplayName);
    return {
      suggested: rules.filter((r) => essentialGroup(r) !== null).sort(byName),
      others: rules.filter((r) => essentialGroup(r) === null).sort(byName),
    };
  }, [rules]);

  const newCount = rules.filter((r) => selected.has(r.appPackageName) && !r.isWhitelisted).length;
  // Nada a mudar: so sai (o botao diz isso: "Continuar sem liberar nada").
  const changed = rules.some((r) => selected.has(r.appPackageName) !== r.isWhitelisted);

  function toggle(pkg: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(pkg)) next.delete(pkg);
      else next.add(pkg);
      return next;
    });
  }

  function confirm() {
    if (!changed) {
      router.back();
      return;
    }
    save.mutate(
      rules.map((r) => toInput(r, selected.has(r.appPackageName))),
      {
        onSuccess: () => router.back(),
        onError: () => Alert.alert(t("parental.essentials.cardTitle"), t("common.genericError")),
      },
    );
  }

  const renderRow = (r: AppRuleDto, i: number) => {
    const on = selected.has(r.appPackageName);
    const group = essentialGroup(r);
    return (
      <View key={r.id}>
        {i > 0 ? <View className="h-px bg-border" /> : null}
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={r.appDisplayName}
          accessibilityState={{ checked: on }}
          onPress={() => toggle(r.appPackageName)}
          className="min-h-[56px] flex-row items-center gap-3 py-2 active:opacity-60"
        >
          <View className={`h-10 w-10 items-center justify-center rounded-xl ${group ? "bg-brand-50" : "bg-surface-alt"}`}>
            <Ionicons
              name={group ? GROUP_ICON[group] : "apps-outline"}
              size={20}
              color={group ? colors.brand[600] : colors["ink-muted"]}
            />
          </View>
          <View className="flex-1">
            <Text variant="title">{r.appDisplayName}</Text>
            {group ? (
              <Text variant="caption" color="muted">
                {t(`parental.essentials.group.${group}`)}
              </Text>
            ) : null}
          </View>
          <Ionicons
            name={on ? "checkbox" : "square-outline"}
            size={26}
            color={on ? colors.brand[500] : colors["ink-muted"]}
          />
        </Pressable>
      </View>
    );
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t("parental.essentials.title", { name })}
        subtitle={t("parental.essentials.subtitle")}
        onBack={() => router.back()}
      />

      {isLoading ? (
        <ActivityIndicator className="mt-10" color={colors.brand[500]} />
      ) : rules.length === 0 ? (
        <Card className="mt-2 items-center gap-2 py-8">
          <Ionicons name="apps-outline" size={28} color={colors["ink-muted"]} />
          <Text variant="body" color="muted" className="text-center">
            {t("parental.essentials.empty", { name })}
          </Text>
        </Card>
      ) : (
        <>
          {suggested.length > 0 ? (
            <>
              <Text variant="label" color="muted" className="mb-1 mt-3">
                {t("parental.essentials.suggested")}
              </Text>
              <Card padded={false} className="px-4">
                {suggested.map(renderRow)}
              </Card>
            </>
          ) : null}

          {others.length > 0 ? (
            <>
              <Text variant="label" color="muted" className="mb-1 mt-5">
                {t("parental.essentials.others")}
              </Text>
              <Card padded={false} className="px-4">
                {others.map(renderRow)}
              </Card>
            </>
          ) : null}

          <Button
            className="mt-6"
            label={
              newCount > 0
                ? t("parental.essentials.confirm", { count: newCount })
                : changed
                  ? t("common.save")
                  : t("parental.essentials.confirmNone")
            }
            variant={newCount > 0 ? "primary" : "secondary"}
            loading={save.isPending}
            onPress={confirm}
          />
        </>
      )}
    </ScreenContainer>
  );
}

/** Rota so existe onde ha enforcement (nao no iPhone) -- ver lib/platformCapabilities.ts. */
export default function EssentialsScreen() {
  return (
    <RequireCapability enabled={capabilities.guardianEnforcementControls} redirectTo="/parental">
      <EssentialsScreenImpl />
    </RequireCapability>
  );
}
