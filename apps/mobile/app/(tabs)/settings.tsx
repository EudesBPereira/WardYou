import { useEffect, useState } from "react";
import { View, Linking, Platform, Share } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import {
  ScreenContainer,
  ScreenHeader,
  Card,
  Text,
  ListItem,
  Button,
  Badge,
  Avatar,
  Select,
  Toggle,
} from "@/components/ui";
import { colors } from "@/theme";
import { mockUser } from "@/lib/mockData";
import { setLanguage, SUPPORTED_LANGUAGES, type AppLanguage } from "@/i18n";
import { useSession } from "@/stores/session";
import { useAppLock } from "@/stores/appLock";
import { authenticateBiometric, hasDeviceAuth } from "@/services/auth/biometrics";
import { confirmSensitive } from "@/services/auth/confirmSensitive";
import { authApi } from "@/services/api/auth";
import { useMyProfile } from "@/features/profile/queries";
import { ProfileButton } from "@/components/ProfileButton";
import { legalUrl } from "@/lib/legal";
import { siteUrl, CONTACT_EMAIL } from "@/lib/siteLinks";
import { appVersionLabel, collectDiagnostics } from "@/lib/appInfo";
import { buildDiagnosticsLines, buildMailto } from "@/lib/reportMailto";

export default function SettingsScreen() {
  const { t, i18n } = useTranslation();
  const current = i18n.language as AppLanguage;
  const session = useSession((s) => s.session);
  const profileName = session?.fullName ?? mockUser.name;
  const profileEmail = session?.email ?? mockUser.email;
  const { data: profile } = useMyProfile();
  const appProfile = profile?.appProfile ?? "member";

  // Children see only language + logout; elders keep their own sharing
  // controls; management entries (parental, elder care, zones) are for adults.
  const isChild = appProfile === "child";
  const isElder = appProfile === "elder";
  const showManagement = appProfile === "guardian";
  const showSharing = !isChild;

  // Biometric app lock (WhatsApp-style): only offered when the device actually
  // has an enrolled fingerprint/face. Turning it on requires a live biometric.
  const lockEnabled = useAppLock((s) => s.enabled);
  const setLockEnabled = useAppLock((s) => s.setEnabled);
  const [canLock, setCanLock] = useState(false);
  useEffect(() => {
    hasDeviceAuth().then(setCanLock);
  }, []);

  // Sair da conta derruba TODA a protecao de uma vez: sem sessao nao ha
  // localizacao, nem regras, nem SOS. Exige autenticacao como as demais.
  async function handleLogout() {
    if (!(await confirmSensitive(t("settings.confirmLogout")))) return;
    await authApi.logout();
  }

  function openLink(url: string) {
    Linking.openURL(url).catch(() => {});
  }

  // "Reportar problema": abre o e-mail ja com diagnostico NAO sensivel (versao,
  // SO, modelo, idioma, papel). Nunca e-mail/nome/localizacao/token/IDs.
  function reportProblem() {
    const diag = buildDiagnosticsLines(collectDiagnostics(current, appProfile), {
      appVersion: t("settings.report.diagApp"),
      os: t("settings.report.diagOs"),
      device: t("settings.report.diagDevice"),
      language: t("settings.report.diagLanguage"),
      role: t("settings.report.diagRole"),
    });
    const body = `${t("settings.report.bodyIntro")}\n\n\n---\n${t("settings.report.diagHeader")}\n${diag.join("\n")}`;
    openLink(buildMailto(CONTACT_EMAIL, t("settings.report.subject"), body));
  }

  function shareApp() {
    Share.share({ message: `${t("settings.shareMessage")}\n${siteUrl("home", i18n.language)}` }).catch(() => {});
  }

  async function toggleAppLock(next: boolean) {
    // Confirm the owner is present before either enabling OR disabling.
    const ok = await authenticateBiometric(t("appLock.confirm"));
    if (!ok) return;
    await setLockEnabled(next);
  }

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t("settings.title")}
        subtitle={t("settings.subtitle")}
        action={<ProfileButton />}
      />

      {/* Profile */}
      <Card onPress={() => router.navigate("/profile" as never)} className="mt-2 flex-row items-center gap-3">
        <Avatar
          name={profileName}
          uri={profile?.avatarUrl ?? session?.avatarUrl ?? null}
          size="lg"
          status="online"
        />
        <View className="flex-1">
          <Text variant="title">{profileName}</Text>
          <Text variant="caption" color="muted">
            {profileEmail}
          </Text>
          <Text variant="caption" color="brand" className="mt-0.5">
            {t("settings.profileAction")}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors["ink-subtle"]} />
      </Card>

      {/* Premium: ESCONDIDO no lancamento (D9). Nao ha cobranca ainda, e um card de
          destaque que levava a um "Em breve" era beco sem saida. Voltar quando
          houver paywall de verdade. */}

      {/* Protection & sharing — filtered by profile */}
      {showSharing ? (
        <Card padded={false} className="mt-4 px-4">
          {showManagement ? (
            <>
              <ListItem title={t("settings.safetyZones")} icon="map" iconTone="safe" onPress={() => router.navigate("/zones" as never)} />
              <View className="h-px bg-border" />
              <ListItem title={t("settings.usageRestrictions")} icon="time" iconTone="warning" onPress={() => router.navigate("/parental" as never)} />
              <View className="h-px bg-border" />
              <ListItem title={t("settings.elderCare")} icon="heart" iconTone="danger" onPress={() => router.navigate("/elder" as never)} />
              <View className="h-px bg-border" />
            </>
          ) : null}
          <ListItem title={t("settings.locationSharing")} icon="location" iconTone="brand" onPress={() => router.navigate("/consents" as never)} />
          {!isElder ? (
            <>
              <View className="h-px bg-border" />
              <ListItem title={t("settings.notifications")} icon="notifications" iconTone="brand" onPress={() => router.navigate("/notifications" as never)} />
            </>
          ) : null}
          {/* Tambem para o idoso: e um adulto, e e aqui que se baixam os dados e
              se exclui a conta (LGPD e exigencia da Play Store). */}
          <View className="h-px bg-border" />
          <ListItem title={t("settings.privacy")} icon="lock-closed" iconTone="neutral" onPress={() => router.navigate("/privacy" as never)} />
        </Card>
      ) : null}

      {/* App lock (WhatsApp-style). Same condition AppLockGate uses to arm it: with
          biometrics only, a phone with just a PIN was locked by default and had
          no switch to turn it off. The child's app never locks. */}
      {Platform.OS !== "web" && canLock && !isChild ? (
        <>
          <Text variant="label" color="muted" className="mb-2 mt-6">
            {t("appLock.section")}
          </Text>
          <Card padded={false} className="px-4">
            <ListItem
              title={t("appLock.settingTitle")}
              subtitle={t("appLock.settingBody")}
              icon="finger-print"
              iconTone="brand"
              trailing={<Toggle value={lockEnabled} onValueChange={toggleAppLock} />}
            />
          </Card>
        </>
      ) : null}

      {/* Language — defaults to the device language detected on install;
          the dropdown lets the user override it. */}
      <View className="mt-6">
        <Select
          label={t("settings.language")}
          sheetTitle={t("settings.language")}
          value={current}
          options={SUPPORTED_LANGUAGES.map((lang) => ({ value: lang, label: t(`language.${lang}`) }))}
          onChange={(lang) => setLanguage(lang)}
        />
      </View>

      {/* Ajuda e sobre: documentos legais e contato (abrem no navegador). */}
      <Text variant="label" color="muted" className="mb-2 mt-6">
        {t("settings.helpSection")}
      </Text>
      <Card padded={false} className="px-4">
        <ListItem
          title={t("settings.terms")}
          icon="document-text"
          iconTone="neutral"
          onPress={() => openLink(legalUrl("terms", current))}
        />
        <View className="h-px bg-border" />
        <ListItem
          title={t("settings.privacyPolicy")}
          icon="shield-checkmark"
          iconTone="neutral"
          onPress={() => openLink(legalUrl("privacy", current))}
        />
        <View className="h-px bg-border" />
        <ListItem
          title={t("settings.kidsNotice")}
          icon="happy"
          iconTone="neutral"
          onPress={() => openLink(siteUrl("kids", current))}
        />
        <View className="h-px bg-border" />
        <ListItem
          title={t("settings.contactUs")}
          icon="chatbubble-ellipses"
          iconTone="brand"
          onPress={() => openLink(siteUrl("contact", current))}
        />
        {/* Reportar e compartilhar: a crianca nao ve (ve so o que ja via). */}
        {!isChild ? (
          <>
            <View className="h-px bg-border" />
            <ListItem
              title={t("settings.report.title")}
              subtitle={t("settings.report.subtitle")}
              icon="bug"
              iconTone="warning"
              onPress={reportProblem}
            />
            <View className="h-px bg-border" />
            <ListItem
              title={t("settings.shareApp")}
              icon="share-social"
              iconTone="brand"
              onPress={shareApp}
            />
          </>
        ) : null}
      </Card>

      {/* Logout. A crianca NAO sai da conta sozinha: sair derruba toda a
          protecao (sem sessao nao ha localizacao, regras nem SOS), e quem
          autenticava a saida era o PIN do aparelho, que a crianca conhece. */}
      {isChild ? (
        <Text variant="caption" color="muted" className="mt-6 text-center">
          {t("settings.childLogoutHint")}
        </Text>
      ) : (
        <Button
          label={t("settings.logout")}
          variant="secondary"
          icon="log-out"
          className="mt-6"
          onPress={handleLogout}
        />
      )}

      {!isChild ? (
        <Text variant="caption" color="subtle" className="mt-6 text-center">
          {t("settings.version", { version: appVersionLabel() })}
        </Text>
      ) : null}

      {/* Dev-only shortcut to the component gallery (hidden in release builds) */}
      {__DEV__ ? (
        <View className="mt-3 items-center">
          <Badge label="Kitchen sink → /kitchen-sink" tone="neutral" />
        </View>
      ) : null}
    </ScreenContainer>
  );
}
