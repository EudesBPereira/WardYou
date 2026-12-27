import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Text, Button } from "@/components/ui";
import { colors } from "@/theme";
import { useSession } from "@/stores/session";
import { useAppLock, consumeRelockSuppression } from "@/stores/appLock";
import { useMyProfile } from "@/features/profile/queries";
import { authenticateBiometric, hasDeviceAuth } from "@/services/auth/biometrics";

/**
 * WhatsApp-style biometric lock. Wraps the app: while authenticated and the
 * lock is enabled, a full-screen shield covers everything until the owner
 * passes biometrics. Re-locks whenever the app returns from the background.
 * Never arms on the login screen (gated on session status), so a logged-out
 * user is never asked for a fingerprint.
 */
/** Ausencia minima para re-trancar. Ver o comentario no listener de AppState. */
const RELOCK_MIN_AWAY_MS = 2_000;

export function AppLockGate({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const authed = useSession((s) => s.status === "authenticated");
  const { enabled, hydrated, locked, lock, unlock, alarmOpen } = useAppLock();
  const [prompting, setPrompting] = useState(false);
  const appState = useRef(AppState.currentState);

  // Um aparelho SEM biometria e SEM bloqueio de tela nao tem como autenticar
  // ninguem: `authenticateBiometric` sempre falha. Como o app lock passou a vir
  // LIGADO por padrao, armar nesse aparelho trancaria o usuario para fora do app
  // PARA SEMPRE — inclusive de Ajustes, que fica atras do proprio bloqueio.
  // `null` = ainda verificando; nao arma ate saber.
  const [podeAutenticar, setPodeAutenticar] = useState<boolean | null>(null);
  useEffect(() => {
    hasDeviceAuth().then(setPodeAutenticar);
  }, []);

  // O app da CRIANCA nunca se autotranca.
  //
  // Decisao do fundador em 2026-09-11, depois de ver na pratica: a crianca abria
  // o proprio app e batia numa tela pedindo digital. O app dela existe para ela
  // ver tarefas, progresso e tempo restante -- trancar isso atras de biometria
  // transforma o app num app que a dona nao consegue usar.
  //
  // Nao abre buraco de seguranca: o que precisava de protecao no aparelho da
  // crianca nunca foi a ABERTURA do app, e sim as acoes sensiveis (desligar
  // protecao, mexer em limites), que passam por `confirmSensitive` uma a uma.
  // O bloqueio de tela inteira aqui sempre foi para o aparelho do responsavel,
  // onde o risco e a crianca pegar o telefone do pai.
  //
  // Enquanto o perfil ainda nao carregou, NAO arma: um falso bloqueio na cara
  // da crianca e pior que a fracao de segundo em que o aparelho do responsavel
  // fica destravado no arranque -- ali a defesa real continua sendo o
  // `confirmSensitive` de cada acao.
  const { data: profile } = useMyProfile();
  const perfilCrianca = profile?.appProfile === "child";

  const active = authed && hydrated && enabled && podeAutenticar === true && !perfilCrianca && !!profile;
  // Espelho em ref para o listener de AppState (montado uma vez) enxergar o
  // valor atual em vez do capturado no primeiro render.
  const activeRef = useRef(active);
  activeRef.current = active;

  // FIXED 2026-09-11 (achado de QA, Redmi Note 10, perfil recem-virado
  // "member"): `active` so decidia SE MOSTRAR a sobreposicao de bloqueio --
  // nunca decidia se `children` (o app de verdade) podia ser tocado. Enquanto
  // `profile` (rede) e `podeAutenticar` (chamada nativa) ainda nao resolveram,
  // `active` e `false` de proposito (para a CRIANCA nunca ver um bloqueio
  // falso antes do perfil carregar -- ver o comentario acima), mas isso
  // renderizava `children` SEM NENHUMA cobertura: o app de verdade (mapa da
  // familia incluido) ficava tocavel durante essa janela, num aparelho ADULTO
  // com o bloqueio ligado. Reproduzido ao vivo: cancelar o prompt automatico
  // (que so aparece DEPOIS que `active` vira true) fecha o app numa transicao
  // de AppState que pode reabrir essa mesma janela (profile refazendo fetch),
  // e um toque nela caiu direto no card do mapa por baixo -- sem nenhuma
  // autenticacao. `(tabs)/_layout.tsx` ja documentava exatamente este padrao
  // pra outro caso: "the full adult menu flashes for a frame... and that
  // flash was tappable".
  //
  // A correcao NAO pode voltar a armar cedo demais para a crianca (isso foi
  // decisao deliberada, ver o comentario acima) nem abrir de novo essa janela
  // para o adulto -- as duas coisas de uma vez so saem renderizando um estado
  // NEUTRO enquanto a decisao esta pendente: nem o app real, nem uma cobranca
  // de biometria (que poderia ser a crianca vendo algo que nao devia).
  const decidingLock = authed && hydrated && enabled && (podeAutenticar === null || !profile);

  // Re-lock on every background → foreground transition (like WhatsApp).
  //
  // FIXED 2026-12-22 (emulador): com o app ABERTO, tocar numa notificacao do
  // proprio WardYou (ou abrir um link wardyou://) entrega o intent a activity
  // que ja esta na frente -- o Android faz pause -> onNewIntent -> resume em
  // milissegundos, o React Native reporta isso como "background" -> "active" e
  // o bloqueio pedia digital/PIN de novo. Ninguem saiu do app. Num SOS, era o
  // responsavel tocando no aviso e esbarrando num PIN antes de ver o mapa.
  // Uma ida de verdade (home, trocar de app, entregar o telefone) leva bem
  // mais que isso, entao ausencias abaixo de RELOCK_MIN_AWAY_MS nao re-trancam.
  const backgroundAt = useRef(0);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      const prev = appState.current;
      appState.current = next;
      if (next !== "active") {
        if (prev === "active") backgroundAt.current = Date.now();
        return;
      }
      if (prev.match(/inactive|background/) && useAppLock.getState().enabled) {
        const blip = backgroundAt.current > 0 && Date.now() - backgroundAt.current < RELOCK_MIN_AWAY_MS;
        // A native share sheet / export flow just backgrounded us on purpose —
        // see suppressNextRelock() in stores/appLock.ts. Consume it and skip
        // this one re-lock instead of demanding biometrics again.
        if (consumeRelockSuppression()) return;
        // Se JA estava trancado, `lock()` nao muda estado nenhum e o efeito de
        // auto-prompt abaixo nao dispara -- era assim que se voltava ao app e
        // encontrava a tela de bloqueio parada, sem prompt nenhum. Pedir de
        // novo aqui e o que torna "sair e voltar" um caminho de recuperacao.
        // `promptUnlock` ja se protege sozinho quando o portao esta inativo;
        // `lock()` continua valendo em qualquer caso, pois so marca o estado --
        // quem decide mostrar algo e `active` no render.
        // The alarm screen asks for authentication itself; prompting here too
        // stacked prompts on top of it. The effect below prompts once it closes.
        if (useAppLock.getState().alarmOpen) lock();
        else if (useAppLock.getState().locked) void promptUnlockRef.current();
        else if (!blip) lock();
      }
    });
    return () => sub.remove();
  }, [lock]);

  // Gera um id por tentativa. Uma tentativa PENDURADA que resolve tarde
  // demais nao pode pisar no estado de
  // uma tentativa mais nova via seu proprio `finally`/resultado.
  const promptAttemptRef = useRef(0);

  const promptUnlock = async (origem: "auto" | "usuario" = "auto") => {
    // `activeRef`, nao `active`: este metodo e chamado de dentro do listener de
    // AppState, que e montado UMA vez e captura o valor do primeiro render.
    //
    // Sem esta guarda o app da CRIANCA -- onde o portao esta desligado de
    // proposito e nenhuma tela de bloqueio existe -- disparava o prompt de
    // biometria do sistema a cada volta ao primeiro plano: `locked` nasce true
    // no store e nunca e limpo quando o portao esta inativo, entao o ramo de
    // retentativa abaixo pedia digital sem NADA por tras. Visto em campo em
    // 2026-09-11, no Redmi.
    if (!activeRef.current) return;
    // A guarda de "ja estou pedindo" vale SO para a tentativa automatica.
    //
    // Um toque explicito no botao nunca pode ser descartado: se a pessoa esta
    // tocando, e exatamente porque a tentativa anterior nao funcionou. Quando
    // o prompt do SO nao sobe, a promessa fica pendurada ate o teto de tempo,
    // e aplicar a guarda aqui deixava o botao VIVO E INERTE por ate um minuto
    // -- medido no aparelho em 2026-09-11: o mesmo toque, no mesmo ponto, nao
    // fazia nada e passados 70s abria o prompt normalmente. Era esse o
    // "nao abre a opcao de desbloquear" relatado pelo fundador.
    if (origem === "auto" && prompting) return;
    const myAttempt = ++promptAttemptRef.current;
    // authenticateBiometric ja larga a tentativa pendurada antes de pedir de novo;
    // o id acima impede que o resultado tardio dela derrube o estado da nova.
    setPrompting(true);
    try {
      const ok = await authenticateBiometric(t("appLock.prompt"));
      if (myAttempt !== promptAttemptRef.current) return; // resultado tardio de uma tentativa ja substituida
      if (ok) unlock();
    } finally {
      // `finally`: se authenticateBiometric lancar, `prompting` ficaria true
      // para sempre e a tela de bloqueio viraria uma prisao -- ver o
      // comentario do botao, abaixo. So a tentativa MAIS RECENTE limpa o
      // estado (ver promptAttemptRef acima).
      if (myAttempt === promptAttemptRef.current) setPrompting(false);
    }
  };
  const promptUnlockRef = useRef(promptUnlock);
  promptUnlockRef.current = promptUnlock;

  // Auto-prompt assim que o bloqueio fica visivel.
  //
  // O atraso nao e estetico: o BiometricPrompt do Android NAO sobe se a
  // activity ainda nao estiver resumed, e quando ele nao sobe a promessa nunca
  // resolve. O AppState "active" do React Native chega antes disso em alguns
  // aparelhos (visto no POCO em 2026-09-11), entao pedir no mesmo tick e pedir
  // cedo demais.
  useEffect(() => {
    if (!(active && locked) || alarmOpen) return;
    // 600ms, nao 250: o BiometricPrompt do Android nao sobe enquanto a
    // activity nao estiver resumed, e no POCO 250ms ainda era cedo demais --
    // a primeira tentativa se perdia e so o toque manual resolvia.
    const id = setTimeout(() => void promptUnlockRef.current("auto"), 600);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, locked, alarmOpen]);

  // A tela de bloqueio e clara: a aba SOS (fundo escuro) por baixo precisa largar
  // os icones claros da barra de status enquanto esta coberta. Ver ScreenContainer.
  const covered = decidingLock || (active && locked);
  useEffect(() => {
    useAppLock.setState({ covered });
  }, [covered]);

  if (decidingLock) {
    return (
      <View style={{ flex: 1 }} className="items-center justify-center bg-background">
        <ActivityIndicator color={colors.brand[500]} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      {/* Coberto nao basta: o leitor de tela lia (e acionava) a familia por tras do
          bloqueio. O alarme do antifurto autentica sozinho e fica de fora. */}
      <View
        style={{ flex: 1 }}
        importantForAccessibility={covered && !alarmOpen ? "no-hide-descendants" : "auto"}
        accessibilityElementsHidden={covered && !alarmOpen}
      >
        {children}
      </View>
      {active && locked ? (
        // Limpa de proposito (pedido do fundador, 2026-12-26, exemplo do WhatsApp):
        // cadeado, titulo e um botao. O prompt do sistema ja explica digital/PIN.
        <View className="absolute inset-0 items-center justify-center bg-background px-8">
          <Ionicons name="lock-closed" size={64} color={colors.brand[500]} />
          <Text variant="h2" className="mb-6 mt-8 text-center">
            {t("appLock.title")}
          </Text>
          {/* Sem `loading={prompting}` DE PROPOSITO. O Button desabilita quando
              loading e true (isDisabled = disabled || loading), e este e o
              UNICO caminho de volta para dentro do app: se o prompt do SO nao
              subir, um botao desabilitado tranca o dono para fora ate ele
              forcar a parada do app. Foi exatamente o que aconteceu no POCO em
              2026-09-11 -- "WardYou bloqueado" com spinner eterno e nenhum
              BiometricPrompt no logcat. O feedback visual aqui e o proprio
              prompt do sistema; a guarda `prompting` dentro de promptUnlock ja
              evita prompt duplicado. */}
          <Button
            label={t("appLock.unlock")}
            variant="ghost"
            className="border border-border"
            style={{ borderRadius: 999 }}
            onPress={() => void promptUnlock("usuario")}
          />
        </View>
      ) : null}
    </View>
  );
}
