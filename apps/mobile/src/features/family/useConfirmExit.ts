import { Alert } from "react-native";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/services/api/client";
import { confirmSensitive } from "@/services/auth/confirmSensitive";
import { useEndMembership } from "./queries";

/** Asks, authenticates and ends a membership: mine, or someone else's (admin). */
export function useConfirmExit() {
  const { t } = useTranslation();
  const end = useEndMembership();

  function confirmExit(p: {
    familyId: string;
    familyName: string;
    /** Someone else (admin only). Omitted = I am the one leaving. */
    member?: { id: string; name: string; isChild: boolean };
    onDone?: () => void;
  }) {
    const { member } = p;
    const title = member
      ? t("family.exit.removeTitle", { name: member.name })
      : t("family.exit.leaveTitle", { family: p.familyName });
    const body = member
      ? t(member.isChild ? "family.exit.removeChildBody" : "family.exit.removeBody", { name: member.name })
      : t("family.exit.leaveBody");
    const action = member ? t("family.exit.remove") : t("family.exit.leave");
    Alert.alert(title, body, [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: action,
        style: "destructive",
        onPress: async () => {
          if (!(await confirmSensitive(title))) return;
          end.mutate(
            { familyId: p.familyId, memberId: member?.id },
            {
              onSuccess: () => p.onDone?.(),
              onError: (e) =>
                Alert.alert(
                  title,
                  e instanceof ApiError && e.code === "LAST_GUARDIAN"
                    ? t("family.exit.lastGuardian")
                    : t("common.genericError"),
                ),
            },
          );
        },
      },
    ]);
  }

  return { confirmExit, isPending: end.isPending };
}
