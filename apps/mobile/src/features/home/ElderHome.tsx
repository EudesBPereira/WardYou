import { useEffect, useState } from "react";
import { View, Pressable, ActivityIndicator, Alert } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ScreenContainer, Card, Text, TypeScaleProvider } from "@/components/ui";
import { ElderSos } from "@/features/elder/ElderSos";
import { isDoseLate } from "@/features/elder/medLogic";
import { ProfileButton } from "@/components/ProfileButton";
import { colors } from "@/theme";
import { useMocks } from "@/lib/env";
import { getCurrentPosition } from "@/services/location/locationService";
import { useReportLocation } from "@/features/family/queries";
import { useMyMedications, useMyCheckInStatus, useCheckIn, useMyAdherence, useMarkTaken } from "@/features/elder/queries";

/** DaysOfWeek bitmask uses bit0=Mon…bit6=Sun; JS getDay() has 0=Sunday. */
function isForToday(daysOfWeek: number): boolean {
  const day = new Date().getDay();
  const bit = day === 0 ? 1 << 6 : 1 << (day - 1);
  return (daysOfWeek & bit) !== 0;
}

/** Home screen for elder mode: oversized, low-noise UI — a big SOS action,
 *  today's medications and nothing to manage. */
export function ElderHome() {
  const { t } = useTranslation();
  const { data: medications = [] } = useMyMedications();
  const { data: checkInStatus } = useMyCheckInStatus();
  const { data: adherence = [] } = useMyAdherence();
  const checkIn = useCheckIn();
  const markTaken = useMarkTaken();
  const reportLocation = useReportLocation();

  // Relogio da tela: a lista nao muda sozinha quando passa o horario do remedio,
  // entao um tique por minuto reavalia "atrasado" sem depender de refetch.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  // Best-effort position report so caregivers see the elder on the family map.
  useEffect(() => {
    if (useMocks) return;
    getCurrentPosition({ prompt: false }).then((coords) => {
      if (!coords) return;
      reportLocation.mutate({
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracyMeters: coords.accuracy,
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const todayMeds = medications
    .filter((m) => m.isActive && isForToday(m.daysOfWeek))
    .flatMap((m) =>
      m.times.map((time) => ({
        id: `${m.id}-${time}`,
        medicationId: m.id,
        time,
        name: m.name,
        dosage: m.dosage,
        taken: adherence.some((a) => a.medicationId === m.id && a.time === time),
      })),
    )
    .map((d) => ({ ...d, late: isDoseLate(d.time, d.taken, now) }))
    .sort((a, b) => a.time.localeCompare(b.time));
  const lateMeds = todayMeds.filter((m) => m.late);

  return (
    // Escala tipografica idoso (corpo 20, titulos 26, minimo 16) -- todo Text
    // daqui para dentro herda, sem tocar nos componentes.
    <TypeScaleProvider scale="elder">
    <ScreenContainer>
      <View className="flex-row items-center justify-between py-2">
        <View className="flex-1">
          <Text variant="h1">WardYou</Text>
        </View>
        <ProfileButton />
      </View>

      {/* Remedio atrasado: primeiro, antes de qualquer outra coisa da tela. */}
      {lateMeds.length > 0 ? (
        <Card className="mt-2 flex-row items-center gap-3 border border-danger-500/40 bg-danger-50">
          <Ionicons name="alarm" size={32} color={colors.danger[600]} />
          <View className="flex-1">
            <Text variant="title" color="danger">
              {t("elderHome.lateTitle", { count: lateMeds.length })}
            </Text>
            <Text variant="body" color="muted">
              {t("elderHome.lateBody", { name: lateMeds[0].name, time: lateMeds[0].time })}
            </Text>
          </View>
        </Card>
      ) : null}

      {/* SOS direto: o mesmo HoldButton da aba SOS (segurar), sem trocar de tela. */}
      <ElderSos />

      {/* Daily check-in — a single tap to tell caregivers "I'm okay today". */}
      <Card
        onPress={
          checkInStatus?.checkedInToday
            ? undefined
            : () => checkIn.mutate(undefined, { onError: () => Alert.alert(t("elderHome.checkInTitle"), t("common.genericError")) })
        }
        className={`mt-4 flex-row items-center gap-3 ${checkInStatus?.checkedInToday ? "border border-safe-500/30" : ""}`}
      >
        <View className={`h-12 w-12 items-center justify-center rounded-2xl ${checkInStatus?.checkedInToday ? "bg-safe-50" : "bg-brand-50"}`}>
          <Ionicons
            name={checkInStatus?.checkedInToday ? "checkmark-circle" : "hand-left"}
            size={24}
            color={checkInStatus?.checkedInToday ? colors.safe[600] : colors.brand[500]}
          />
        </View>
        <View className="flex-1">
          <Text variant="title">
            {checkInStatus?.checkedInToday ? t("elderHome.checkInDone") : t("elderHome.checkInTitle")}
          </Text>
          <Text variant="caption" color="muted">
            {checkInStatus?.checkedInToday ? t("elderHome.checkInDoneBody") : t("elderHome.checkInBody")}
          </Text>
        </View>
        {checkIn.isPending ? <ActivityIndicator color={colors.brand[500]} /> : null}
      </Card>

      {/* Today's medications */}
      <Text variant="h2" className="mt-7">
        {t("elderHome.medsTitle")}
      </Text>
      {todayMeds.length === 0 ? (
        <Card className="mt-3 items-center gap-2 py-8">
          <Ionicons name="medkit-outline" size={30} color={colors["ink-muted"]} />
          <Text variant="body" color="muted">
            {t("elderHome.medsEmpty")}
          </Text>
        </Card>
      ) : (
        <Card padded={false} className="mt-3 px-4">
          {todayMeds.map((med, i) => (
            <View key={med.id}>
              {i > 0 ? <View className="h-px bg-border" /> : null}
              <View className="flex-row items-center gap-3 py-4">
                <View className={`h-14 min-w-[64px] items-center justify-center rounded-2xl px-2 ${med.taken ? "bg-safe-50" : med.late ? "bg-danger-50" : "bg-brand-50"}`}>
                  <Text variant="label" color={med.taken ? "safe" : med.late ? "danger" : "brand"}>
                    {med.time}
                  </Text>
                </View>
                <View className="flex-1">
                  <Text variant="title">{med.name}</Text>
                  <Text variant="body" color="muted">
                    {med.taken ? t("elderHome.medTaken") : med.dosage ?? ""}
                  </Text>
                  {med.late ? (
                    <Text variant="label" color="danger">
                      {t("elderHome.medLate")}
                    </Text>
                  ) : null}
                </View>
                {/* One big tap: "tomei" — logs adherence for the caregiver. */}
                {med.taken ? (
                  <Ionicons name="checkmark-circle" size={34} color={colors.safe[700]} />
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("elderHome.medTakeAction", { name: med.name })}
                    disabled={markTaken.isPending}
                    onPress={() =>
                      markTaken.mutate(
                        { medicationId: med.medicationId, time: med.time },
                        { onError: () => Alert.alert(t("elderHome.medsTitle"), t("common.genericError")) },
                      )
                    }
                    // safe-700 + texto branco = 5.9:1 (o safe-500 antigo dava 2.6:1).
                    // 56 dp de altura minima: botao de idoso.
                    className="min-h-[56px] min-w-[96px] items-center justify-center rounded-2xl bg-safe-700 px-5 py-3 active:bg-safe-800"
                  >
                    <Text variant="body-strong" color="inverse">
                      {t("elderHome.medTake")}
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          ))}
        </Card>
      )}

      {/* My family */}
      <Card onPress={() => router.navigate("/elder/my-family" as never)} className="mt-6 flex-row items-center gap-3 py-5">
        <View className="h-12 w-12 items-center justify-center rounded-2xl bg-brand-50">
          <Ionicons name="people" size={24} color={colors.brand[500]} />
        </View>
        <View className="flex-1">
          <Text variant="title">{t("elderHome.familyTitle")}</Text>
          <Text variant="body" color="muted">
            {t("elderHome.familyBody")}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors["ink-subtle"]} />
      </Card>
    </ScreenContainer>
    </TypeScaleProvider>
  );
}
