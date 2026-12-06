import { useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { ScreenContainer, Logo, Text, Button } from "@/components/ui";
import { Checkbox } from "@/components/ui/Checkbox";
import { LegalLinkedText } from "@/features/legal/LinkedText";
import { TERMS_VERSION, parseBirthYear } from "@/lib/legal";
import { AuthField } from "@/features/auth/AuthField";
import { authApi } from "@/services/api/auth";
import { ApiError } from "@/services/api/client";

/**
 * Aceite de Termos + ano de nascimento para conta que nasceu SEM o formulario
 * de cadastro (login pelo Google cria a conta no primeiro acesso). O AuthGate
 * segura aqui toda conta com `termsAccepted === false` -- nada do app abre antes.
 * Mesma prova do cadastro por e-mail: versao do texto, IP e data/hora (API).
 */
export default function AcceptTermsScreen() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [birthYearRaw, setBirthYearRaw] = useState("");
  const [accepted, setAccepted] = useState(false); // nunca pre-marcada (LGPD art. 8)
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const birthYear = parseBirthYear(birthYearRaw);
  const canSubmit = birthYear !== null && accepted;

  async function onSubmit() {
    if (loading) return;
    if (birthYear === null) {
      setError(t("legal.birthYearInvalid"));
      return;
    }
    if (!accepted) return;
    setError(null);
    setLoading(true);
    try {
      await authApi.acceptTermsLate({ acceptedTermsVersion: TERMS_VERSION, birthYear });
      // O AuthGate le o perfil de novo e leva adiante (onboarding, etc.).
      await queryClient.invalidateQueries({ queryKey: ["profile", "me"] });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("auth.errors.generic"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <ScreenContainer>
      <View className="items-center gap-3 pt-8">
        <Logo size={64} />
        <Text variant="h1" className="text-center">
          {t("legal.late.title")}
        </Text>
        <Text variant="body" color="muted" className="text-center">
          {t("legal.late.body")}
        </Text>
      </View>

      <View className="mt-7 gap-4">
        <AuthField
          label={t("legal.birthYear")}
          icon="calendar-outline"
          value={birthYearRaw}
          onChangeText={(v) => setBirthYearRaw(v.replace(/\D/g, "").slice(0, 4))}
          keyboardType="number-pad"
          maxLength={4}
          placeholder={t("legal.birthYearPlaceholder")}
          error={error}
        />
        <Text variant="caption" color="muted" className="-mt-2">
          {t("legal.birthYearHelp")}
        </Text>

        <Checkbox checked={accepted} onChange={setAccepted} accessibilityLabel={t("legal.acceptA11y")}>
          <LegalLinkedText i18nKey="legal.accept" variant="body" />
        </Checkbox>
        {!canSubmit ? (
          <Text variant="caption" color="muted" className="-mt-2">
            {t("legal.late.required")}
          </Text>
        ) : null}

        <Button label={t("legal.late.action")} loading={loading} disabled={!canSubmit} onPress={onSubmit} className="mt-2" />
        <Button label={t("legal.late.signOut")} variant="ghost" onPress={() => authApi.logout()} />
      </View>
    </ScreenContainer>
  );
}
