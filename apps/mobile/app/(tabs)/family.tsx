import { useEffect, useRef, useState } from "react";
import { View, ActivityIndicator, Share, Alert, Pressable } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import {
  ScreenContainer,
  ScreenHeader,
  Card,
  Text,
  Avatar,
  Badge,
  ListItem,
  InputModal,
  Button,
  ErrorState,
} from "@/components/ui";
import { colors } from "@/theme";
import { suppressNextRelock } from "@/stores/appLock";
import { FamilyPicker, useChosenFamily } from "@/features/family/FamilyPicker";
import {
  useFamilyMembers,
  useMyFamilies,
  useCreateFamily,
  useFamilyInvite,
  useJoinFamily,
  type FamilyMemberVM,
} from "@/features/family/queries";
import { ProfileButton } from "@/components/ProfileButton";
import { InviteGuardianCard } from "@/features/family/InviteGuardianCard";
import { useMyProfile } from "@/features/profile/queries";
import { useSession } from "@/stores/session";
import { joinErrorKey } from "@/features/family/joinError";
import { useConfirmExit } from "@/features/family/useConfirmExit";
import { RoleSelectModal, type AssignableRole } from "@/features/family/RoleSelectModal";
import { ApproveMemberModal } from "@/features/family/ApproveMemberModal";

function MemberRow({ member }: { member: FamilyMemberVM }) {
  const { t } = useTranslation();
  const low = member.battery !== null && member.battery <= 15;
  return (
    <ListItem
      leading={<Avatar name={member.name} uri={member.avatarUrl} status={member.status} />}
      title={member.name}
      subtitle={`${t(`roles.${member.role}`)} · ${member.locationLabel}`}
      onPress={() => router.navigate(`/family/${member.id}` as never)}
      trailing={
        <View className="flex-row items-center gap-2">
          {low ? (
            <Badge label={t("family.battery", { n: member.battery })} tone="warning" />
          ) : (
            <Text variant="mono" color="subtle">
              {member.battery === null ? "—" : `${member.battery}%`}
            </Text>
          )}
        </View>
      }
    />
  );
}

function PendingMembers({ members }: { members: FamilyMemberVM[] }) {
  const { t } = useTranslation();
  const [reviewing, setReviewing] = useState<FamilyMemberVM | null>(null);
  if (members.length === 0) return null;

  // C5/E7/D5: em vez do V/X cego, abre uma tela de revisao: o responsavel
  // confirma (ou troca) o papel e, se for crianca, da o consentimento parental.
  return (
    <View className="mt-5">
      <Text variant="label" color="muted" className="mb-1">
        {t("family.pending.title")}
      </Text>
      <Card padded={false} className="px-4">
        {members.map((m, i) => (
          <View key={m.id}>
            {i > 0 ? <View className="h-px bg-border" /> : null}
            <ListItem
              leading={<Avatar name={m.name} uri={m.avatarUrl} />}
              title={m.name}
              subtitle={
                m.declaredRole === "child" || m.declaredRole === "elder" || m.declaredRole === "guardian"
                  ? t("family.pending.subtitleRole", { role: t(`roles.${m.declaredRole}`) })
                  : t("family.pending.subtitleNoRole")
              }
              onPress={() => setReviewing(m)}
              trailing={
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("family.pending.review")}
                  onPress={() => setReviewing(m)}
                  className="h-9 flex-row items-center rounded-full bg-brand-50 px-4 active:opacity-70"
                >
                  <Text variant="label" color="brand">
                    {t("family.pending.review")}
                  </Text>
                </Pressable>
              }
            />
          </View>
        ))}
      </Card>
      <ApproveMemberModal member={reviewing} onClose={() => setReviewing(null)} />
    </View>
  );
}

function Group({ title, members }: { title: string; members: FamilyMemberVM[] }) {
  if (members.length === 0) return null;
  return (
    <View className="mt-5">
      <Text variant="label" color="muted" className="mb-1">
        {title}
      </Text>
      <Card padded={false} className="px-4">
        {members.map((m, i) => (
          <View key={m.id}>
            {i > 0 ? <View className="h-px bg-border" /> : null}
            <MemberRow member={m} />
          </View>
        ))}
      </Card>
    </View>
  );
}

export default function FamilyScreen() {
  const { t } = useTranslation();
  const { data: members = [], isLoading } = useFamilyMembers();
  const familiesQuery = useMyFamilies();
  const families = familiesQuery.data ?? [];
  // No answer from the server: not the moment to offer "create a family".
  const unknown = familiesQuery.isError && !familiesQuery.data;
  const createFamily = useCreateFamily();
  const invite = useFamilyInvite();
  const join = useJoinFamily();
  const exit = useConfirmExit();
  const { data: profile } = useMyProfile();
  const myUserId = useSession((s) => s.session?.userId ?? null);

  const [createOpen, setCreateOpen] = useState(false);
  const [inviteRoleOpen, setInviteRoleOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const hasFamily = families.length > 0;
  const { active: activeFamilies, familyId, choose: chooseFamily } = useChosenFamily(families);

  // "Primeiros passos" da home abre direto o passo certo: ?create=1 (criar a
  // familia) ou ?invite=1 (escolher quem convidar). Roda uma vez por parametro.
  const params = useLocalSearchParams<{ create?: string; invite?: string }>();
  const handledParamRef = useRef<string | null>(null);
  useEffect(() => {
    const wanted = params.create ? "create" : params.invite ? "invite" : null;
    if (!wanted || handledParamRef.current === wanted) return;
    if (wanted === "create" && !hasFamily) {
      handledParamRef.current = wanted;
      setCreateOpen(true);
    } else if (wanted === "invite" && hasFamily) {
      handledParamRef.current = wanted;
      setInviteRoleOpen(true);
    }
  }, [params.create, params.invite, hasFamily]);

  const pending = members.filter((m) => m.membershipStatus === "pending");
  // With several families, one at a time: mixed, the same person showed up twice.
  // Requests to join (above) are never filtered, so none goes unseen.
  const activeMembers = members.filter(
    (m) => m.membershipStatus === "active" && (activeFamilies.length < 2 || m.familyId === familyId),
  );
  const responsibles = activeMembers.filter(
    (m) => m.role === "admin" || m.role === "guardian",
  );
  const dependents = activeMembers.filter(
    (m) => m.role === "child" || m.role === "elder",
  );
  // Achado de QA 2026-09-11: antes desta secao existir, um membro com papel
  // "member"/"dependent" (ex.: trocado de Criança pra Membro via Alterar
  // papel) nao caia em NENHUM dos dois grupos acima -- so ficava rotulado
  // errado (ver o fix em queries.ts), e corrigir SO o rotulo sem isto faria a
  // pessoa DESAPARECER da tela de Família inteira, o que e pior. Um "member"
  // e um adulto que nao administra a família nem e um dependente gerenciado.
  const others = activeMembers.filter((m) => m.role === "member" || m.role === "dependent");

  // K8: o convite carrega o papel de quem vai receber (crianca, idoso, adulto),
  // entao o link abre o cadastro e o app da pessoa ja sabe o que ela e.
  function handleInvite() {
    if (!hasFamily) {
      setCreateOpen(true);
      return;
    }
    setInviteRoleOpen(true);
  }

  async function shareInvite(role: AssignableRole) {
    setInviteRoleOpen(false);
    try {
      const data = await invite.mutateAsync({ familyId: familyId ?? families[0].id, role });
      suppressNextRelock();
      const key = role === "child" ? "shareMessageChild" : role === "elder" ? "shareMessageElder" : "shareMessage";
      await Share.share({
        message: t(`family.invite.${key}`, { code: data.inviteCode, link: data.inviteLink }),
      }).catch(() => {
        // Web/no share sheet: show the code so it can be copied manually.
        Alert.alert(t("family.invite.title"), `${data.inviteCode}
${data.inviteLink}`);
      });
    } catch {
      Alert.alert(t("family.invite.title"), t("auth.errors.generic"));
    }
  }

  async function handleCreate(name: string) {
    try {
      await createFamily.mutateAsync({ name });
      setCreateOpen(false);
      // Encadeia: criada a familia, o proximo passo e convidar alguem (R3).
      setInviteRoleOpen(true);
    } catch {
      // Keep the modal open so the name is not lost.
      Alert.alert(t("family.create.title"), t("common.genericError"));
    }
  }

  async function handleJoin(code: string) {
    setJoinError(null);
    try {
      // Joining from an adult who's already in the app → plain member.
      await join.mutateAsync({ inviteCode: code.trim().toUpperCase() });
      setJoinOpen(false);
      Alert.alert(t("family.join.title"), t("family.join.success"));
    } catch (e) {
      setJoinError(t(joinErrorKey(e)));
    }
  }

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t("family.title")}
        subtitle={t("family.subtitle")}
        action={<ProfileButton />}
      />

      {unknown ? (
        <ErrorState onRetry={() => void familiesQuery.refetch()} retrying={familiesQuery.isFetching} />
      ) : null}

      <FamilyPicker families={activeFamilies} value={familyId} onChange={chooseFamily} />

      {/* Invite / create family */}
      <Card onPress={handleInvite} className={unknown ? "hidden" : "mt-2 flex-row items-center gap-3"}>
        <View className="h-11 w-11 items-center justify-center rounded-2xl bg-brand-50">
          <Ionicons name={hasFamily ? "link" : "add"} size={22} color={colors.brand[500]} />
        </View>
        <View className="flex-1">
          <Text variant="title">
            {hasFamily ? t("family.invite.title") : t("family.empty.action")}
          </Text>
          <Text variant="caption" color="muted">
            {hasFamily ? t("family.invite.subtitle") : t("family.empty.body")}
          </Text>
        </View>
        {invite.isPending ? (
          <ActivityIndicator color={colors.brand[500]} />
        ) : (
          <Ionicons name={hasFamily ? "share-outline" : "chevron-forward"} size={20} color={colors["ink-subtle"]} />
        )}
      </Card>

      {/* Convite do 2o responsavel (so aparece com crianca na familia e um unico
          responsavel; dispensavel e lembrado). Abre o convite ja como "guardian". */}
      {hasFamily ? (
        <InviteGuardianCard
          userId={myUserId}
          appProfile={profile?.appProfile ?? "member"}
          activeRoles={activeMembers.map((m) => m.role)}
          loading={invite.isPending}
          onInvite={() => void shareInvite("guardian")}
        />
      ) : null}

      {/* Join an existing family by pasting the invite code (child/member side). */}
      <Card
        onPress={() => {
          setJoinError(null);
          setJoinOpen(true);
        }}
        className="mt-3 flex-row items-center gap-3"
      >
        <View className="h-11 w-11 items-center justify-center rounded-2xl bg-surface-alt">
          <Ionicons name="enter-outline" size={22} color={colors["ink-muted"]} />
        </View>
        <View className="flex-1">
          <Text variant="title">{t("family.join.title")}</Text>
          <Text variant="caption" color="muted">
            {t("family.join.subtitle")}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors["ink-subtle"]} />
      </Card>

      {isLoading ? (
        <ActivityIndicator className="mt-10" color={colors.brand[500]} />
      ) : (
        <>
          <PendingMembers members={pending} />
          <Group title={t("family.responsibles")} members={responsibles} />
          <Group title={t("family.members")} members={others} />
          <Group title={t("family.dependents")} members={dependents} />
        </>
      )}

      {/* Leaving is always possible for an adult, without asking anyone. */}
      {families
        .filter((f) => f.myRole !== "child" && f.myRole !== "dependent" && f.myStatus === 1)
        .map((f) => (
          <Button
            key={f.id}
            label={families.length > 1 ? t("family.exit.leaveNamed", { family: f.name }) : t("family.exit.leave")}
            variant="ghost"
            icon="exit-outline"
            className="mt-6"
            loading={exit.isPending}
            onPress={() => exit.confirmExit({ familyId: f.id, familyName: f.name })}
          />
        ))}

      <RoleSelectModal
        visible={inviteRoleOpen}
        title={t("family.invite.roleTitle")}
        subtitle={t("family.invite.roleSubtitle")}
        loading={invite.isPending}
        onSelect={shareInvite}
        onClose={() => setInviteRoleOpen(false)}
      />

      <InputModal
        visible={createOpen}
        title={t("family.create.title")}
        subtitle={t("family.create.subtitle")}
        placeholder={t("family.create.placeholder")}
        confirmLabel={t("family.empty.action")}
        autoCapitalize="words"
        loading={createFamily.isPending}
        onConfirm={handleCreate}
        onClose={() => setCreateOpen(false)}
      />

      <InputModal
        visible={joinOpen}
        title={t("family.join.title")}
        subtitle={t("family.join.subtitle")}
        placeholder={t("family.join.placeholder")}
        confirmLabel={t("family.join.title")}
        autoCapitalize="characters"
        loading={join.isPending}
        error={joinError}
        onConfirm={handleJoin}
        onClose={() => setJoinOpen(false)}
      />
    </ScreenContainer>
  );
}
