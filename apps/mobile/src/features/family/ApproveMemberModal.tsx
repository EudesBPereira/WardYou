import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, View, Alert } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Text, Button } from "@/components/ui";
import { Checkbox } from "@/components/ui/Checkbox";
import { colors } from "@/theme";
import { ApiError } from "@/services/api/client";
import { confirmSensitive } from "@/services/auth/confirmSensitive";
import { PARENTAL_CONSENT_TEXT_VERSION } from "@/lib/legal";
import { ASSIGNABLE_ROLES, type AssignableRole } from "./RoleSelectModal";
import { useApproveMember, useRejectMember, type FamilyMemberVM } from "./queries";

const ROLE_ICONS: Record<AssignableRole, keyof typeof Ionicons.glyphMap> = {
  child: "happy",
  elder: "heart",
  member: "person",
  guardian: "shield-checkmark",
};

function list(value: unknown): string[] {
  return Array.isArray(value) ? (value as string[]) : [];
}

/** Papel que o proprio convite/pedido ja declarou -- "member" e o padrao do
 *  servidor quando ninguem escolheu, entao NAO conta como escolha: o
 *  responsavel precisa confirmar quem a pessoa e (C5/E7). */
function requestedRole(m: FamilyMemberVM): AssignableRole | null {
  return m.declaredRole === "child" || m.declaredRole === "elder" || m.declaredRole === "guardian"
    ? (m.declaredRole as AssignableRole)
    : null;
}

export interface ApproveMemberModalProps {
  member: FamilyMemberVM | null;
  onClose: () => void;
}

/**
 * Aprovacao de um membro pendente, no lugar do V/X cego.
 *
 *  1. Mostra QUEM pediu e o papel que ele declarou; o responsavel confirma ou
 *     troca (sem papel declarado, precisa escolher).
 *  2. Se o papel final e CRIANCA (D5 / LGPD art. 14, par. 1 / ECA Digital art.
 *     19): texto de consentimento parental ESPECIFICO e EM DESTAQUE, declaracao
 *     de que e pai/mae/responsavel legal, e autenticacao (confirmSensitive).
 *     A versao do texto vai para a API (`parentalConsent.textVersion`).
 *  3. Se a API responder PARENTAL_CONSENT_REQUIRED (a pessoa declarou ser menor
 *     de 18 no cadastro, mesmo com papel de adulto), o mesmo bloco aparece.
 *
 * Recusar fica sempre disponivel: nada aqui prende o responsavel.
 */
export function ApproveMemberModal({ member, onClose }: ApproveMemberModalProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const approve = useApproveMember();
  const reject = useRejectMember();
  const [role, setRole] = useState<AssignableRole | null>(null);
  const [declared, setDeclared] = useState(false);
  const [minorFlag, setMinorFlag] = useState(false);

  // Reinicia ao abrir para outro membro.
  useEffect(() => {
    setRole(member ? requestedRole(member) : null);
    setDeclared(false);
    setMinorFlag(false);
  }, [member?.id]);

  if (!member) return null;
  const needsParental = role === "child" || minorFlag;
  const busy = approve.isPending || reject.isPending;
  const requested = requestedRole(member);
  const canApprove = !!role && (!needsParental || declared);

  async function onApprove() {
    if (!member || !role) return;
    // Consentir por uma crianca e ato do responsavel: confirma que e ele no aparelho.
    if (needsParental && !(await confirmSensitive(t("approve.confirmPrompt")))) return;
    approve.mutate(
      {
        familyId: member.familyId,
        memberId: member.id,
        role,
        ...(needsParental ? { parentalConsent: { textVersion: PARENTAL_CONSENT_TEXT_VERSION } } : {}),
      },
      {
        onSuccess: () => {
          onClose();
          // Crianca aprovada: o aparelho dela nasce com TUDO bloqueado (firewall
          // default-deny). Leva o responsavel direto a liberar os apps essenciais.
          if (role === "child" && member.userId) {
            router.push(`/parental/${member.userId}/essentials` as never);
          }
        },
        onError: (e) => {
          if (e instanceof ApiError && e.code === "PARENTAL_CONSENT_REQUIRED") {
            setMinorFlag(true);
            Alert.alert(t("approve.title", { name: member.name }), t("approve.minorDeclared"));
          } else if (e instanceof ApiError && e.code === "CHILD_ROLE_REQUIRES_MINOR") {
            Alert.alert(t("approve.title", { name: member.name }), t("approve.childNeedsMinor"));
          } else {
            Alert.alert(t("approve.title", { name: member.name }), t("common.genericError"));
          }
        },
      },
    );
  }

  function onReject() {
    if (!member) return;
    reject.mutate(
      { familyId: member.familyId, memberId: member.id },
      {
        onSuccess: onClose,
        onError: () => Alert.alert(t("approve.title", { name: member.name }), t("common.genericError")),
      },
    );
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={busy ? undefined : onClose}>
      <Pressable className="flex-1 justify-end bg-overlay" onPress={busy ? undefined : onClose}>
        <Pressable
          className="max-h-[92%] rounded-t-3xl bg-surface px-5 pt-5"
          style={{ paddingBottom: insets.bottom + 20 }}
          onPress={() => {}}
        >
          <View className="mb-3 h-1 w-10 self-center rounded-full bg-border" />
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <Text variant="h2">{t("approve.title", { name: member.name })}</Text>
            <Text variant="body" color="muted" className="mt-1">
              {requested
                ? t("approve.requested", { role: t(`roles.${requested}`) })
                : t("approve.noRole", { name: member.name })}
            </Text>

            <Text variant="label" color="muted" className="mb-2 mt-4">
              {t("approve.chooseRole")}
            </Text>
            <View className="gap-2">
              {ASSIGNABLE_ROLES.map((r) => {
                const selected = role === r;
                return (
                  <Pressable
                    key={r}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    disabled={busy}
                    onPress={() => setRole(r)}
                    className={
                      selected
                        ? "flex-row items-center gap-3 rounded-2xl border-2 border-brand-500 bg-brand-50 px-4 py-3"
                        : "flex-row items-center gap-3 rounded-2xl border-2 border-transparent bg-surface-alt px-4 py-3"
                    }
                  >
                    <Ionicons name={ROLE_ICONS[r]} size={20} color={colors.brand[500]} />
                    <View className="flex-1">
                      <Text variant="title">
                        {t(`roles.${r}`)}
                        {r === requested ? ` · ${t("approve.requestedTag")}` : ""}
                      </Text>
                      <Text variant="caption" color="muted">
                        {t(`family.roleSelect.${r}`)}
                      </Text>
                    </View>
                    {selected ? <Ionicons name="checkmark-circle" size={22} color={colors.brand[500]} /> : null}
                  </Pressable>
                );
              })}
            </View>

            {role === "elder" ? (
              <Text variant="caption" color="muted" className="mt-3">
                {t("approve.elderNote", { name: member.name })}
              </Text>
            ) : null}
            {role === "member" || role === "guardian" ? (
              <Text variant="caption" color="muted" className="mt-3">
                {t("approve.adultNote", { name: member.name })}
              </Text>
            ) : null}

            {needsParental ? (
              <View className="mt-4 gap-2 rounded-2xl border-2 border-warning-500 bg-warning-100 p-4">
                <View className="flex-row items-center gap-2">
                  <Ionicons name="document-text" size={20} color={colors.warning[700]} />
                  <Text variant="title" className="flex-1">
                    {t("parentalConsent.title")}
                  </Text>
                </View>
                {minorFlag && role !== "child" ? (
                  <Text variant="label" className="text-warning-700">
                    {t("approve.minorDeclared")}
                  </Text>
                ) : null}
                <Text variant="body">{t("parentalConsent.intro", { name: member.name })}</Text>
                <Text variant="body-strong">{t("parentalConsent.collectsTitle")}</Text>
                {list(t("parentalConsent.collects", { returnObjects: true })).map((item) => (
                  <View key={item} className="flex-row gap-2">
                    <Text variant="body">{"•"}</Text>
                    <Text variant="body" className="flex-1">
                      {item}
                    </Text>
                  </View>
                ))}
                <Text variant="body-strong" className="mt-1">
                  {t("parentalConsent.rightsTitle")}
                </Text>
                <Text variant="body">{t("parentalConsent.rights")}</Text>
                <Checkbox checked={declared} onChange={setDeclared} className="mt-2">
                  <Text variant="body-strong">{t("parentalConsent.declaration", { name: member.name })}</Text>
                </Checkbox>
              </View>
            ) : null}

            <Button
              label={needsParental ? t("approve.consentAndApprove") : t("common.approve")}
              size="lg"
              loading={approve.isPending}
              disabled={!canApprove || busy}
              onPress={onApprove}
              className="mt-5"
            />
            {!canApprove ? (
              <Text variant="caption" color="muted" className="mt-1 text-center">
                {!role ? t("approve.pickRoleHint") : t("approve.declareHint")}
              </Text>
            ) : null}
            <Button
              label={t("common.reject")}
              variant="secondary"
              loading={reject.isPending}
              disabled={busy}
              onPress={onReject}
              className="mt-2"
            />
            <Button label={t("common.cancel")} variant="ghost" disabled={busy} onPress={onClose} className="mt-1" />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
