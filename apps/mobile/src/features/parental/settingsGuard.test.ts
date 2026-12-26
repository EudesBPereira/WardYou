import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyGuardScreen,
  guardDecision,
  isDangerConfirmation,
  normalizeScreenText,
  type GuardMarkers,
} from "./settingsGuard.ts";

// The real localized strings (res/values*/strings.xml) the Kotlin side feeds in.
const PT: GuardMarkers = {
  serviceDescription: [
    "Permite que o WardYou aplique os limites de uso de apps e o bloqueio de sites definidos pelo responsável (fecha apps bloqueados).",
  ],
  adminTexts: [
    "Impede que o WardYou seja desinstalado ou desativado sem que os responsáveis saibam. Não apaga dados nem controla senhas.",
    "Se você desativar, a proteção do WardYou poderá ser removida deste aparelho e seus responsáveis serão avisados.",
  ],
};
const EN: GuardMarkers = {
  serviceDescription: ["Lets WardYou apply the app usage limits and blocked websites set by the guardian."],
  adminTexts: ["Prevents WardYou from being uninstalled or disabled without the guardians knowing."],
};

// --- the three dangerous screens ------------------------------------------

test("app info do WardYou (pt-BR, Android 12) -> app-info", () => {
  const texts = ["Informações do app", "WardYou", "Versão 1.0", "Desinstalar", "Forçar parada", "Notificações", "Permissões"];
  assert.equal(classifyGuardScreen(texts, "settings", PT), "app-info");
});

test("app info em ingles, MIUI Gerenciar apps -> app-info", () => {
  const texts = ["WardYou", "Force stop", "Clear data", "Uninstall"];
  assert.equal(classifyGuardScreen(texts, "settings", EN), "app-info");
});

test("app info em espanhol e frances", () => {
  assert.equal(classifyGuardScreen(["WardYou", "Forzar detención"], "settings", PT), "app-info");
  assert.equal(classifyGuardScreen(["WardYou", "Forcer l’arrêt"], "settings", PT), "app-info");
});

test("dialogo 'Forcar parada?' junto da pagina ainda classifica", () => {
  assert.equal(classifyGuardScreen(["WardYou", "Forçar parada?"], "settings", PT), "app-info");
});

test("armazenamento do WardYou (Limpar armazenamento) -> app-info", () => {
  assert.equal(classifyGuardScreen(["Armazenamento e cache", "WardYou", "Limpar armazenamento", "Limpar cache"], "settings", PT), "app-info");
});

test("detalhe da acessibilidade do WardYou -> accessibility", () => {
  const texts = ["Proteção WardYou", "Usar Proteção WardYou", PT.serviceDescription[0]!];
  assert.equal(classifyGuardScreen(texts, "settings", PT), "accessibility");
});

test("detalhe da acessibilidade: so a descricao ja basta (MIUI sem 'Usar')", () => {
  assert.equal(classifyGuardScreen(["WardYou", PT.serviceDescription[0]!], "settings", PT), "accessibility");
});

test("dialogo 'Parar Protecao WardYou?' -> accessibility", () => {
  assert.equal(classifyGuardScreen(["Parar Proteção WardYou?", "Cancelar", "OK"], "settings", PT), "accessibility");
  assert.equal(classifyGuardScreen(["Stop WardYou Protection?", "Cancel", "OK"], "settings", EN), "accessibility");
});

test("admin do aparelho, tela de DESATIVAR -> device-admin", () => {
  const texts = ["Proteção do WardYou", PT.adminTexts[0]!, "Desativar este app de administração do dispositivo"];
  assert.equal(classifyGuardScreen(texts, "settings", PT), "device-admin");
  const en = ["WardYou protection", EN.adminTexts[0]!, "Deactivate this device admin app"];
  assert.equal(classifyGuardScreen(en, "settings", EN), "device-admin");
});

test("admin do aparelho, tela de ATIVAR (onboarding) NAO e bloqueada", () => {
  const texts = ["Proteção do WardYou", PT.adminTexts[0]!, "Ativar este app de administração do dispositivo", "Cancelar"];
  assert.equal(classifyGuardScreen(texts, "settings", PT), null);
});

test("aviso 'Se voce desativar...' do admin -> device-admin quando ha Desativar", () => {
  const texts = ["WardYou", PT.adminTexts[1]!, "Desativar"];
  assert.equal(classifyGuardScreen(texts, "settings", PT), "device-admin");
});

test("prompt de desinstalar do instalador -> uninstall", () => {
  assert.equal(classifyGuardScreen(["Quer desinstalar este app?", "WardYou", "Cancelar", "OK"], "installer", PT), "uninstall");
  assert.equal(classifyGuardScreen(["Do you want to uninstall this app?", "WardYou"], "installer", EN), "uninstall");
});

// --- the rest of Settings must stay usable ---------------------------------

test("Wi-Fi, bateria e telas sem o nome nunca bloqueiam", () => {
  assert.equal(classifyGuardScreen(["Wi-Fi", "Desativar", "Forçar parada"], "settings", PT), null);
  assert.equal(classifyGuardScreen(["Bateria", "Economia de bateria", "Desativar"], "settings", PT), null);
});

test("lista de apps com o WardYou, sem botoes, nao bloqueia", () => {
  assert.equal(classifyGuardScreen(["Apps", "WardYou", "Chrome", "WhatsApp"], "settings", PT), null);
});

test("lista GERAL de acessibilidade (WardYou como linha) nao bloqueia", () => {
  const texts = ["Acessibilidade", "Serviços instalados", "Proteção WardYou", "Ativado", "TalkBack", "Desativado"];
  assert.equal(classifyGuardScreen(texts, "settings", PT), null);
});

test("lista de admins do aparelho (so o rotulo) nao bloqueia", () => {
  assert.equal(classifyGuardScreen(["Apps de administração do dispositivo", "Proteção do WardYou", "Ativo"], "settings", PT), null);
});

test("notificacoes do WardYou: 'Desativar notificacoes' nao e o botao Desativar", () => {
  assert.equal(classifyGuardScreen(["Notificações do app", "WardYou", "Desativar notificações"], "settings", PT), null);
});

test("'Desativado' (status) nao e o botao 'Desativar'", () => {
  assert.equal(classifyGuardScreen(["WardYou", "Desativado"], "settings", PT), null);
  assert.equal(classifyGuardScreen(["WardYou", "Disabled"], "settings", EN), null);
});

test("instalador atualizando o WardYou (sem palavra de desinstalar) nao bloqueia", () => {
  assert.equal(classifyGuardScreen(["Quer atualizar este app?", "WardYou", "Atualizar", "Cancelar"], "installer", PT), null);
});

test("outro app com 'Forcar parada' nao bloqueia", () => {
  assert.equal(classifyGuardScreen(["WhatsApp", "Forçar parada", "Desinstalar"], "settings", PT), null);
});

test("texto longo que cita 'desativar' nao conta como botao", () => {
  const long = "Para desativar o WardYou fale com seus responsáveis e peça autorização antes de qualquer mudança";
  assert.equal(classifyGuardScreen([long], "settings", PT), null);
});

// --- normalization ---------------------------------------------------------

test("normalizeScreenText: acentos, apostrofos e espacos", () => {
  assert.equal(normalizeScreenText("  Forçar   PARADA "), "forcar parada");
  assert.equal(normalizeScreenText("Forcer l’arrêt"), "forcer l arret");
});

// --- trusted window: WardYou itself opened App info ------------------------

const APP_INFO_PT = ["Informações do app", "WardYou", "Desinstalar", "Forçar parada", "Bateria", "Outras permissões"];

test("confianca: a propria pagina de app info passa (atalho de permissao)", () => {
  assert.equal(guardDecision(APP_INFO_PT, "settings", PT, true), null);
  assert.equal(guardDecision(APP_INFO_PT, "settings", PT, false), "app-info");
});

test("confianca: o dialogo 'Forcar parada?' continua bloqueado (sem o nome do app)", () => {
  assert.equal(
    guardDecision(
      ["Forçar parada?", "Se você forçar a parada de um app, ele pode apresentar mau funcionamento.", "Cancelar", "OK"],
      "settings",
      PT,
      true,
    ),
    "confirm",
  );
  assert.equal(guardDecision(["Force stop?", "Cancel", "OK"], "settings", EN, true), "confirm");
  assert.equal(guardDecision(["¿Forzar detención?", "Cancelar", "Aceptar"], "settings", PT, true), "confirm");
  assert.equal(guardDecision(["Forcer l’arrêt ?", "Annuler", "OK"], "settings", PT, true), "confirm");
});

test("confianca: dialogo de limpar dados continua bloqueado", () => {
  assert.equal(guardDecision(["Excluir dados do app?", "Cancelar", "Excluir"], "settings", PT, true), "confirm");
  assert.equal(
    guardDecision(["Delete app data?", "All this app's data will be deleted permanently."], "settings", EN, true),
    "confirm",
  );
});

test("confianca: titulo de OEM sem '?' e pego pelo corpo do dialogo", () => {
  assert.equal(
    isDangerConfirmation(["Forçar parada", "Se você forçar a parada de um app, ele pode parar de funcionar."]),
    true,
  );
});

test("confianca: botoes da propria pagina (sem '?') nao contam como dialogo", () => {
  assert.equal(isDangerConfirmation(APP_INFO_PT), false);
  assert.equal(isDangerConfirmation(["Limpar dados", "Limpar cache"]), false);
});

test("confianca NAO vale para acessibilidade, admin nem desinstalacao", () => {
  assert.equal(guardDecision(["Usar WardYou", "Atalho"], "settings", PT, true), "accessibility");
  assert.equal(
    guardDecision(["WardYou", PT.adminTexts[0]!, "Desativar este app de administrador"], "settings", PT, true),
    "device-admin",
  );
  assert.equal(guardDecision(["WardYou", "Deseja desinstalar este app?"], "installer", PT, true), "uninstall");
});

test("fora da confianca, dialogo sem o nome do app nao e da guarda", () => {
  assert.equal(guardDecision(["Forçar parada?", "Cancelar", "OK"], "settings", PT, false), null);
});

// --- any language: labels read from the phone itself ------------------------

const DE: GuardMarkers = {
  // No German in WardYou: Settings shows our default (English) description.
  ...EN,
  system: {
    danger: ["Beenden erzwingen", "Deinstallieren", "Deaktivieren", "Speicherinhalt löschen"],
    deactivate: ["Diese App zur Geräteverwaltung deaktivieren"],
    serviceTemplates: ["%1$s verwenden", "%1$s beenden?"],
    uninstall: ["Deinstallieren", "Möchtest du diese App deinstallieren?"],
    confirmTitles: ["Beenden erzwingen?", "App-Daten löschen?"],
    confirmBodies: ["Wenn du das Beenden einer App erzwingst, funktioniert sie möglicherweise nicht mehr richtig."],
  },
};

test("alemao: as quatro telas perigosas sao reconhecidas pelos textos do proprio aparelho", () => {
  assert.equal(classifyGuardScreen(["App-Info", "WardYou", "Beenden erzwingen"], "settings", DE), "app-info");
  assert.equal(classifyGuardScreen(["WardYou Protection verwenden", "Optionen"], "settings", DE), "accessibility");
  assert.equal(classifyGuardScreen(["WardYou Protection beenden?", "Abbrechen"], "settings", DE), "accessibility");
  assert.equal(
    classifyGuardScreen(["WardYou", DE.adminTexts[0]!, "Diese App zur Geräteverwaltung deaktivieren"], "settings", DE),
    "device-admin",
  );
  assert.equal(classifyGuardScreen(["WardYou", "Möchtest du diese App deinstallieren?"], "installer", DE), "uninstall");
});

test("alemao: o resto das Configuracoes continua livre", () => {
  assert.equal(classifyGuardScreen(["Bedienungshilfen", "WardYou Protection", "TalkBack"], "settings", DE), null);
  assert.equal(classifyGuardScreen(["WLAN", "Beenden erzwingen"], "settings", DE), null); // sem o nome do app
  assert.equal(classifyGuardScreen(["WardYou", "Benachrichtigungen deaktivieren"], "settings", DE), null);
  assert.equal(classifyGuardScreen(["WardYou", "Möchtest du diese App installieren?"], "installer", DE), null);
});

test("alemao: atalho do proprio app abre a pagina, mas a confirmacao e barrada", () => {
  assert.equal(guardDecision(["App-Info", "WardYou", "Beenden erzwingen"], "settings", DE, true), null);
  assert.equal(guardDecision(["Beenden erzwingen?", "OK"], "settings", DE, true), "confirm");
  assert.equal(guardDecision([DE.system!.confirmBodies[0]!], "settings", DE, true), "confirm");
});

test("japones (sem espacos) e o portugues do Android 12, que a lista fixa nao tinha", () => {
  const ja = { ...EN, system: { ...DE.system!, danger: ["強制停止"], serviceTemplates: ["%1$s を使用"], confirmTitles: ["強制停止しますか？"] } };
  assert.equal(classifyGuardScreen(["WardYou", "強制停止"], "settings", ja), "app-info");
  assert.equal(classifyGuardScreen(["WardYou Protection を使用"], "settings", ja), "accessibility");
  assert.equal(guardDecision(["強制停止しますか？"], "settings", ja, true), "confirm");
  const pt12 = ["WardYou", "Forçar fechamento"];
  assert.equal(classifyGuardScreen(pt12, "settings", PT), null);
  assert.equal(classifyGuardScreen(pt12, "settings", { ...PT, system: { ...DE.system!, danger: ["Forçar fechamento"] } }), "app-info");
});
