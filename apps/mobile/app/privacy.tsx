import { useState } from "react";
import { View, ActivityIndicator, Alert, Platform, Linking } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ScreenContainer, ScreenHeader, Card, Text, Button, ListItem, InputModal } from "@/components/ui";
import { colors } from "@/theme";
import { suppressNextRelock } from "@/stores/appLock";
import { humanizePascalCase } from "@/lib/humanize";
import { formatDateTime } from "@/lib/formatTime";
import { shareJsonFile } from "@/lib/shareJsonFile";
import { siteUrl } from "@/lib/siteLinks";
import { useSession } from "@/stores/session";
import { confirmSensitive } from "@/services/auth/confirmSensitive";
import { deleteAccountErrorKey, isRetryableInDialog } from "@/features/privacy/deleteAccount";
import {
  usePrivacySummary,
  useMyActions,
  useExportData,
  useRevokeAllConsents,
  useDeleteMyAccount,
} from "@/features/privacy/queries";

export default function PrivacyScreen() {
  const { t, i18n } = useTranslation();
  const { data: summary, isLoading, refetch } = usePrivacySummary();
  const { data: actions } = useMyActions();
  const exportData = useExportData();
  const revokeAll = useRevokeAllConsents();
  const deleteAccount = useDeleteMyAccount();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleExport() {
    try {
      const data = await exportData.mutateAsync();
      const json = JSON.stringify(data, null, 2);
      const name = `wardyou-data-export-${new Date().toISOString().slice(0, 10)}.json`;
      if (Platform.OS === "web") {
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = name;
        link.click();
        URL.revokeObjectURL(url);
        Alert.alert(t("privacy.export"), t("privacy.exportReady"));
      } else {
        suppressNextRelock();
        await shareJsonFile(name, json, t("privacy.export"));
      }
    } catch {
      Alert.alert(t("privacy.title"), t("common.genericError"));
    }
  }

  function handleRevokeAll() {
    Alert.alert(t("privacy.revokeAll"), t("privacy.revokeConfirm"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("privacy.revokeAll"),
        style: "destructive",
        onPress: async () => {
          try {
            const r = await revokeAll.mutateAsync();
            Alert.alert(t("privacy.revokeAll"), t("privacy.revokeDone", { count: r.revokedUserConsents + r.revokedFamilyConsents }));
          } catch {
            Alert.alert(t("privacy.revokeAll"), t("common.genericError"));
          }
        },
      },
    ]);
  }

  // Excluir conta DE VERDADE (K4). Antes isto so "solicitava" e nada era apagado.
  // Camadas: autenticacao do aparelho -> senha (ou confirmacao forte para quem
  // entra so com Google, que nao tem senha) -> servidor -> sessao limpa -> login.
  async function startDeletion() {
    if (!(await confirmSensitive(t("privacy.deleteAuth")))) return;
    setDeleteError(null);
    setDeleteOpen(true);
  }

  function onPasswordSubmitted(password: string) {
    const typed = password.trim() ? password : undefined;
    if (typed) {
      void submitDeletion(typed);
      return;
    }
    // Sem senha: so serve para conta Google. Confirmacao forte explicita, porque
    // aqui nao existe segredo digitado que prove que e o dono.
    Alert.alert(t("privacy.deleteNoPasswordTitle"), t("privacy.deleteNoPasswordBody"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("privacy.deleteConfirmButton"), style: "destructive", onPress: () => void submitDeletion(undefined) },
    ]);
  }

  async function submitDeletion(password: string | undefined) {
    try {
      await deleteAccount.mutateAsync(password);
    } catch (err) {
      const key = deleteAccountErrorKey(err);
      if (isRetryableInDialog(key)) {
        setDeleteError(t(key));
      } else {
        setDeleteOpen(false);
        Alert.alert(t("privacy.deleteTitle"), t(key));
      }
      return;
    }
    // 204: a conta ja nao existe e o token ja nao vale. Limpa a sessao local
    // (NAO chama /auth/logout: daria 401) e o AuthGate volta ao login.
    setDeleteOpen(false);
    await useSession.getState().clear();
  }

  const counts: { key: "devices" | "locationEvents" | "userConsents" | "sosEvents"; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: "devices", icon: "phone-portrait" },
    { key: "locationEvents", icon: "location" },
    { key: "userConsents", icon: "shield-checkmark" },
    { key: "sosEvents", icon: "warning" },
  ];

  return (
    <ScreenContainer>
      <ScreenHeader title={t("privacy.title")} subtitle={t("privacy.subtitle")} onBack={() => router.back()} />

      {isLoading ? (
        <ActivityIndicator className="mt-10" color={colors.brand[500]} />
      ) : !summary ? (
        // Falha de rede: antes isto girava para sempre, sem saida.
        <Card className="mt-2 items-center gap-3 py-8">
          <Text variant="body" color="muted" className="text-center">
            {t("common.loadError")}
          </Text>
          <Button label={t("common.retry")} variant="secondary" fullWidth={false} onPress={() => refetch()} />
        </Card>
      ) : (
        <>
          {/* Data summary */}
          <Text variant="label" color="muted" className="mb-2 mt-2">
            {t("privacy.dataSummary")}
          </Text>
          <View className="flex-row flex-wrap justify-between gap-y-3">
            {counts.map((c) => (
              <Card key={c.key} className="w-[48%] flex-row items-center gap-3">
                <View className="h-10 w-10 items-center justify-center rounded-2xl bg-brand-50">
                  <Ionicons name={c.icon} size={20} color={colors.brand[500]} />
                </View>
                <View>
                  <Text variant="h2">{summary[c.key]}</Text>
                  <Text variant="caption" color="muted">
                    {t(`privacy.count.${c.key}`)}
                  </Text>
                </View>
              </Card>
            ))}
          </View>

          {/* Actions */}
          <Card padded={false} className="mt-6 px-4">
            <ListItem title={t("privacy.export")} subtitle={t("privacy.exportBody")} icon="download" iconTone="brand" onPress={handleExport} />
            <View className="h-px bg-border" />
            <ListItem title={t("privacy.revokeAll")} subtitle={t("privacy.revokeBody")} icon="hand-left" iconTone="warning" onPress={handleRevokeAll} />
          </Card>

          {/* Recent activity */}
          <Text variant="label" color="muted" className="mb-2 mt-6">
            {t("privacy.recentActivity")}
          </Text>
          {!actions || actions.items.length === 0 ? (
            <Card>
              <Text variant="body" color="muted">
                {t("privacy.noActivity")}
              </Text>
            </Card>
          ) : (
            <Card padded={false} className="px-4">
              {actions.items.slice(0, 15).map((a, i) => (
                <View key={a.id}>
                  {i > 0 ? <View className="h-px bg-border" /> : null}
                  <View className="py-3">
                    <Text variant="body">
                      {t(`audit.action.${a.action}`, { defaultValue: humanizePascalCase(a.action) })}
                    </Text>
                    <Text variant="caption" color="subtle">
                      {/* Achado de QA 2026-09-11: toLocaleString() sem locale
                          seguia o idioma do SISTEMA, nao o do app -- data em
                          formato americano numa tela em portugues. */}
                      {formatDateTime(a.createdAt)}
                    </Text>
                  </View>
                </View>
              ))}
            </Card>
          )}

          {/* Excluir conta: explica o que acontece ANTES de pedir qualquer coisa. */}
          <Text variant="label" color="muted" className="mb-2 mt-6">
            {t("privacy.deleteSection")}
          </Text>
          <Card className="gap-2 border border-danger-500/30">
            <Text variant="body-strong">{t("privacy.deleteWhatTitle")}</Text>
            <Text variant="caption" color="muted">
              {t("privacy.deleteWhatBody")}
            </Text>
            <Text variant="caption" color="muted">
              {t("privacy.deleteKeptBody")}
            </Text>
            <Text variant="caption" color="muted">
              {t("privacy.deleteIrreversible")}
            </Text>
          </Card>
          <Button
            label={t("privacy.delete")}
            variant="danger"
            icon="trash"
            className="mt-3"
            loading={deleteAccount.isPending}
            onPress={startDeletion}
          />
          <Text
            variant="caption"
            color="brand"
            className="mb-4 mt-3 text-center"
            onPress={() => Linking.openURL(siteUrl("deleteAccount", i18n.language)).catch(() => {})}
          >
            {t("privacy.deleteWebLink")}
          </Text>

          <InputModal
            visible={deleteOpen}
            title={t("privacy.deleteTitle")}
            subtitle={t("privacy.deletePasswordPrompt")}
            placeholder={t("privacy.deletePasswordPlaceholder")}
            confirmLabel={t("privacy.deleteConfirmButton")}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            allowEmpty
            loading={deleteAccount.isPending}
            error={deleteError}
            onConfirm={onPasswordSubmitted}
            onClose={() => {
              if (!deleteAccount.isPending) setDeleteOpen(false);
            }}
          />
        </>
      )}
    </ScreenContainer>
  );
}
