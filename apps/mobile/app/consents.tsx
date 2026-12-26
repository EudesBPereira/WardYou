import { useCallback, useEffect, useState } from "react";
import * as AppBlock from "@modules/app-block";
import { View, ActivityIndicator, Pressable, AppState, Alert, Platform } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ScreenContainer, ScreenHeader, Card, Text, Toggle, Avatar } from "@/components/ui";
import { colors } from "@/theme";
import {
  getLocationPermissionLevel,
  requestLocationAlwaysPermission,
  type LocationPermissionLevel,
} from "@/services/location/locationService";
import {
  useConsents,
  useSetConsent,
  useFamilyConsents,
  useGrantFamilyConsent,
  useRevokeFamilyConsent,
  CONSENT_TYPES,
  ELDER_CONSENT_TYPES,
  type ConsentTypeName,
} from "@/features/consent/queries";
import { useMyFamilies, useFamilyMembers } from "@/features/family/queries";
import type { FamilySummaryDto } from "@/services/api/types";
import { useMyProfile } from "@/features/profile/queries";
import { ApiError } from "@/services/api/client";
import { confirmSensitive } from "@/services/auth/confirmSensitive";

/**
 * Bug de campo (dúvida A): two active members with the same full name (e.g.
 * two children both named "Tatiane Silva") were indistinguishable in this
 * exact screen — the one place where an admin grants/revokes LOCATION access
 * "on behalf of" a specific person. Acting on the wrong one is a real
 * consequence here, not just a cosmetic annoyance. Until there's a proper
 * per-member nickname (a product decision, not this fix), append a short,
 * stable id suffix ONLY to names that actually collide, so the common case
 * (no duplicates) stays untouched.
 */
function disambiguateNames<T extends { id: string; name: string }>(items: T[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const it of items) counts.set(it.name, (counts.get(it.name) ?? 0) + 1);
  const labels = new Map<string, string>();
  for (const it of items) {
    labels.set(it.id, (counts.get(it.name) ?? 0) > 1 ? `${it.name} (#${it.id.slice(0, 4)})` : it.name);
  }
  return labels;
}

/**
 * Consentimentos concedidos EM NOME DE UMA CRIANCA (D4/L1/L11).
 *
 * So crianca aparece aqui: para adulto (membro, responsavel, idoso) ninguem
 * consente por ele -- cada um liga o proprio compartilhamento no aparelho
 * dele, e a API recusa (ADULT_OWN_CONSENT_REQUIRED). O responsavel pode
 * conceder E REVOGAR (antes so concedia, e o selo "ligado" nao saia nunca).
 */
function FamilyPermissions() {
  const { data: families = [] } = useMyFamilies();
  const managed = families.filter((f) => (f.myRole === "admin" || f.myRole === "guardian") && f.myStatus !== 0);
  return managed.map((f) => <PermissionsOfFamily key={f.id} managed={f} named={managed.length > 1} />);
}

function PermissionsOfFamily({ managed, named }: { managed: FamilySummaryDto; named: boolean }) {
  const { t } = useTranslation();
  const { data: members = [] } = useFamilyMembers();
  const { data: famConsents = [] } = useFamilyConsents(managed.id);
  const grant = useGrantFamilyConsent(managed.id);
  const revoke = useRevokeFamilyConsent(managed.id);

  const kids = members.filter(
    (m) => m.familyId === managed.id && m.userId && m.membershipStatus === "active" && m.declaredRole === "child",
  );
  if (kids.length === 0) return null;
  const displayNames = disambiguateNames(kids);

  const has = (userId: string, type: ConsentTypeName) =>
    famConsents.some((c) => c.userId === userId && c.type === type && c.isActive);

  const PERMS: ConsentTypeName[] = ["LocationSharing", "DeviceStatus"];
  const busy = grant.isPending || revoke.isPending;

  async function onRevoke(userId: string, type: ConsentTypeName) {
    if (!(await confirmSensitive(t("consent.confirmRevoke")))) return;
    revoke.mutate({ userId, type }, { onError: () => Alert.alert(t("consent.title"), t("common.genericError")) });
  }

  return (
    <View className="mt-7">
      <Text variant="h2">{t("consent.family.title")}</Text>
      {named ? <Text variant="label">{managed.name}</Text> : null}
      <Text variant="caption" color="muted" className="mb-3 mt-0.5">
        {t("consent.family.subtitle")}
      </Text>
      <Card padded={false} className="px-4">
        {kids.map((m, i) => (
          <View key={m.id}>
            {i > 0 ? <View className="h-px bg-border" /> : null}
            <View className="flex-row items-center gap-3 py-3">
              <Avatar name={m.name} uri={m.avatarUrl} />
              <View className="flex-1">
                <Text variant="title">{displayNames.get(m.id) ?? m.name}</Text>
                <View className="mt-1 flex-row flex-wrap gap-2">
                  {PERMS.map((type) => {
                    const granted = has(m.userId as string, type);
                    // Conceder e revogar sao a MESMA tecla, com o estado escrito:
                    // "ligado" (toque para desligar) / "desligado" (toque para ligar).
                    return (
                      <Pressable
                        key={type}
                        accessibilityRole="button"
                        accessibilityLabel={`${t(`consent.types.${type}.title`)}: ${
                          granted ? t("consent.family.on") : t("consent.family.off")
                        }`}
                        disabled={busy}
                        onPress={() =>
                          granted
                            ? onRevoke(m.userId as string, type)
                            : grant.mutate(
                                { userId: m.userId as string, type },
                                {
                                  onError: (e) =>
                                    Alert.alert(
                                      t("consent.title"),
                                      e instanceof ApiError && e.code === "ADULT_OWN_CONSENT_REQUIRED"
                                        ? t("consent.family.adultNote")
                                        : t("common.genericError"),
                                    ),
                                },
                              )
                        }
                        className={
                          granted
                            ? "flex-row items-center gap-1 rounded-full bg-safe-50 px-3 py-1.5 active:opacity-70"
                            : "flex-row items-center gap-1 rounded-full bg-surface-alt px-3 py-1.5 active:opacity-70"
                        }
                      >
                        <Ionicons
                          name={granted ? "checkmark-circle" : "add-circle-outline"}
                          size={14}
                          color={granted ? colors.safe[600] : colors["ink-subtle"]}
                        />
                        <Text variant="caption" className={granted ? "text-safe-700" : "text-ink-subtle"}>
                          {t(`consent.types.${type}.title`)} · {granted ? t("consent.family.on") : t("consent.family.off")}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>
          </View>
        ))}
      </Card>
      <Text variant="caption" color="subtle" className="mt-2">
        {t("consent.family.adultNote")}
      </Text>
    </View>
  );
}

export default function ConsentsScreen() {
  const { t } = useTranslation();
  const { data: consents = [], isLoading } = useConsents();
  const { data: profile } = useMyProfile();
  const isChild = profile?.appProfile === "child";
  const isElder = profile?.appProfile === "elder";
  const setConsent = useSetConsent();
  const [locationPerm, setLocationPerm] = useState<LocationPermissionLevel | null>(null);

  const isActive = (type: ConsentTypeName) => consents.some((c) => c.type === type && c.isActive);

  // Reflect the real OS location permission — refreshed when returning from the
  // system settings/permission dialog so the warning below stays accurate.
  const refreshPerm = useCallback(() => {
    getLocationPermissionLevel().then(setLocationPerm).catch(() => {});
  }, []);
  useEffect(() => {
    refreshPerm();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") refreshPerm();
    });
    return () => sub.remove();
  }, [refreshPerm]);

  // Enabling location sharing must also secure the OS "allow all the time"
  // permission — without it the family can't actually see the position (and
  // background/closed-app sharing won't work). If the OS grant is refused we
  // don't flip the consent on.
  async function onToggle(type: ConsentTypeName, active: boolean) {
    // REVOGAR consentimento tira a familia de vista — exige autenticacao.
    // Conceder nao pede nada: e a acao que aumenta protecao.
    if (!active && !(await confirmSensitive(t("consent.confirmRevoke")))) return;
    if (type === "LocationSharing" && active && Platform.OS !== "web") {
      const level = await requestLocationAlwaysPermission();
      setLocationPerm(level);
      if (level === "denied") {
        Alert.alert(
          t("consent.permission.deniedTitle"),
          t("consent.permission.deniedBody"),
          [
            { text: t("common.cancel"), style: "cancel" },
            { text: t("consent.permission.openSettings"), onPress: () => AppBlock.openAppSettings() },
          ],
        );
        return;
      }
    }
    setConsent.mutate(
      { type, active },
      {
        onError: (e) => {
          // D11: a crianca nao desliga a propria localizacao.
          if (e instanceof ApiError && e.code === "CHILD_CANNOT_REVOKE") {
            Alert.alert(t("consent.title"), t("consent.child.cannotRevoke"));
          } else {
            Alert.alert(t("consent.title"), t("common.genericError"));
          }
        },
      },
    );
  }

  // Consent is on but the OS permission isn't "all the time" → actionable hint.
  async function fixPermission() {
    const level = await requestLocationAlwaysPermission();
    setLocationPerm(level);
    // So "denied" (primeiro plano recusado) precisa empurrar para os Ajustes:
    // no segundo plano, requestLocationAlways ja mostra a divulgacao e abre o
    // pedido -- ou os Ajustes, se o sistema nao pergunta mais. Abrir aqui
    // depois de um "Agora não" contornaria a recusa (B2, E2).
    if (level === "denied") AppBlock.openAppSettings();
  }

  const locationWarning =
    isActive("LocationSharing") && locationPerm && locationPerm !== "always"
      ? locationPerm === "denied"
        ? t("consent.permission.denied")
        : t("consent.permission.foregroundOnly")
      : null;

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t("consent.title")}
        subtitle={t("consent.subtitle")}
        onBack={() => router.back()}
      />

      {isChild ? (
        <Card className="mt-2 gap-2">
          <View className="flex-row items-center gap-2">
            <Ionicons name="shield-checkmark" size={20} color={colors.brand[500]} />
            <Text variant="title">{t("consent.child.title")}</Text>
          </View>
          <Text variant="body" color="muted">
            {t("consent.child.body")}
          </Text>
          <Text
            variant="label"
            color="brand"
            accessibilityRole="link"
            onPress={() => router.push("/child-notice" as never)}
          >
            {t("consent.child.seeNotice")}
          </Text>
        </Card>
      ) : isLoading ? (
        <ActivityIndicator className="mt-10" color={colors.brand[500]} />
      ) : (
        <Card padded={false} className="mt-2 px-4">
          {(isElder ? [...CONSENT_TYPES, ...ELDER_CONSENT_TYPES.filter((x) => !CONSENT_TYPES.includes(x))] : CONSENT_TYPES).map((type, idx) => (
            <View key={type}>
              {idx > 0 ? <View className="h-px bg-border" /> : null}
              <View className="flex-row items-center gap-3 py-3.5">
                <View className="flex-1">
                  <Text variant="title">{t(`consent.types.${type}.title`)}</Text>
                  <Text variant="caption" color="muted" className="mt-0.5">
                    {t(`consent.types.${type}.body`)}
                  </Text>
                  {type === "LocationSharing" && locationWarning ? (
                    <Pressable
                      onPress={fixPermission}
                      accessibilityRole="button"
                      className="mt-1.5 flex-row items-center gap-1 active:opacity-70"
                    >
                      <Ionicons name="warning-outline" size={13} color={colors.warning[700]} />
                      <Text variant="caption" className="flex-1 text-warning-700">
                        {locationWarning}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                <Toggle
                  value={isActive(type)}
                  onValueChange={(active) => onToggle(type, active)}
                  accessibilityLabel={t(`consent.types.${type}.title`)}
                />
              </View>
            </View>
          ))}
        </Card>
      )}

      {!isChild ? (
        <Text variant="caption" color="subtle" className="mt-3">
          {t("consent.note")}
        </Text>
      ) : null}

      <FamilyPermissions />

      {/* Bottom breathing room so the last card clears the system nav bar. */}
      <View className="h-10" />
    </ScreenContainer>
  );
}
