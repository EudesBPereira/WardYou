import { Alert } from "react-native";
import i18n from "@/i18n";

/**
 * Confirmacao antes de EXCLUIR (tarefa, regra de app, bloqueio de horario,
 * remedio). Antes cada lixeira de 36 dp apagava no mesmo toque -- ao lado de
 * outro botao de 36 dp, num polegar. Nao e para aprovar/recusar: la a
 * consequencia e pequena e o fluxo e de varios toques seguidos.
 *
 * `body` troca o texto padrao quando "excluir" tem um efeito que merece ser dito.
 */
export function confirmDelete(name: string, onConfirm: () => void, body?: string): void {
  Alert.alert(i18n.t("parental.confirm.title", { name }), body ?? i18n.t("parental.confirm.body"), [
    { text: i18n.t("common.cancel"), style: "cancel" },
    { text: i18n.t("common.delete"), style: "destructive", onPress: onConfirm },
  ]);
}
