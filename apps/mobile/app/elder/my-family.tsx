import { View, ActivityIndicator } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Button, ScreenContainer, ScreenHeader, Card, Text, ListItem, Avatar, TypeScaleProvider } from "@/components/ui";
import { useEmptyText } from "@/components/useEmptyText";
import { colors } from "@/theme";
import { useFamilyMembers, useMyFamilies } from "@/features/family/queries";
import { onePerPerson } from "@/features/family/onePerPerson";
import { useConfirmExit } from "@/features/family/useConfirmExit";
import { useSession } from "@/stores/session";

/**
 * "Quem cuida de voce": a familia do idoso, SO LEITURA, na escala tipografica
 * grande. A aba Familia do adulto traz "Convidar para sua familia", "Entrar por
 * codigo" e acoes de aprovacao -- nada disso cabe (nem funciona) para o
 * perfil idoso, e so confunde. Aqui ele ve quem e quem; quem gerencia a
 * familia sao os responsaveis.
 */
export default function ElderFamilyScreen() {
  const { t } = useTranslation();
  const emptyText = useEmptyText();
  const { data: members = [], isLoading } = useFamilyMembers();
  const { data: families = [] } = useMyFamilies();
  const exit = useConfirmExit();
  const myId = useSession((s) => s.session?.userId);
  const people = onePerPerson(members.filter((m) => m.membershipStatus === "active" && m.userId !== myId));

  return (
    <TypeScaleProvider scale="elder">
      <ScreenContainer>
        <ScreenHeader
          title={t("elderHome.family.title")}
          subtitle={t("elderHome.family.subtitle")}
          onBack={() => router.back()}
        />

        {isLoading ? (
          <ActivityIndicator className="mt-10" color={colors.brand[500]} />
        ) : people.length === 0 ? (
          <Card className="mt-2 items-center gap-2 py-8">
            <Ionicons name="people-outline" size={32} color={colors["ink-muted"]} />
            <Text variant="body" color="muted" className="text-center">
              {emptyText("elderHome.family.empty")}
            </Text>
          </Card>
        ) : (
          <Card padded={false} className="mt-2 px-4">
            {people.map((m, i) => (
              <View key={m.id}>
                {i > 0 ? <View className="h-px bg-border" /> : null}
                <ListItem
                  leading={<Avatar name={m.name} uri={m.avatarUrl} size="lg" />}
                  title={m.name}
                  subtitle={t(`roles.${m.declaredRole}`, { defaultValue: "" })}
                />
              </View>
            ))}
          </Card>
        )}

        <Text variant="caption" color="muted" className="mt-4 text-center">
          {t("elderHome.family.readOnly")}
        </Text>
        {families.map((f) => (
          <Button
            key={f.id}
            label={families.length > 1 ? t("family.exit.leaveNamed", { family: f.name }) : t("family.exit.leave")}
            variant="ghost"
            icon="exit-outline"
            className="mt-4"
            loading={exit.isPending}
            onPress={() =>
              exit.confirmExit({ familyId: f.id, familyName: f.name, onDone: () => router.dismissTo("/(tabs)") })
            }
          />
        ))}
      </ScreenContainer>
    </TypeScaleProvider>
  );
}
