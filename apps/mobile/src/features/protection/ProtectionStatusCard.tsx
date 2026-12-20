import { useAntifurtoStore } from "@/stores/antifurto";
import { useGeofenceStore } from "@/features/zones/geofenceStore";
import { useCallback, useEffect, useState } from "react";
import { AppState, Platform, Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { router } from "expo-router";
import { Button, Card, Text } from "@/components/ui";
import { colors } from "@/theme";
import { useLocationGrantNonce } from "@/services/location/locationService";
import { usePushGrantNonce } from "@/services/push/pushService";
import { pendingSteps } from "@/features/childSetup/setupRules";
import { suppressNextRelock } from "@/stores/appLock";
import { useConsents } from "@/features/consent/queries";
import { diagnosticar, type Diagnostico, type NivelProtecao } from "./diagnostics";

const ICONE: Record<NivelProtecao, keyof typeof Ionicons.glyphMap> = {
  completa: "shield-checkmark",
  limitada: "shield-half",
  acao: "alert-circle",
  offline: "cloud-offline",
};

function tomDoNivel(nivel: NivelProtecao) {
  switch (nivel) {
    case "completa": return { cor: colors.safe[500], texto: colors.safe[700], fundo: colors.safe[50] };
    case "limitada": return { cor: colors.warning[500], texto: colors.warning[700], fundo: colors.warning[100] };
    case "acao":     return { cor: colors.danger[500], texto: colors.danger[600], fundo: colors.danger[50] };
    case "offline":  return { cor: colors["ink-subtle"], texto: colors["ink-subtle"], fundo: colors["surface-alt"] };
  }
}

/**
 * Painel de estado da protecao.
 *
 * Substitui a fila de cards que apareciam UM DE CADA VEZ (acessibilidade ->
 * depois uso -> depois blindagem). Aquele desenho escondia o tamanho da tarefa:
 * a pessoa resolvia um, achava que tinha acabado, e no dia seguinte aparecia
 * outro. Aqui tudo que falta e listado de uma vez, com contagem, e cada item
 * leva direto para a tela de sistema que resolve.
 *
 * Usa o mesmo vocabulario de status do resto do produto: protecao completa,
 * limitada, acao necessaria, offline.
 */
/** Cadencia de re-medicao do painel. Mesmo valor de useTripSharingHealth: alto
 *  o bastante para nao pesar no aparelho da crianca, baixo o bastante para que
 *  ninguem fique olhando uma leitura velha achando que e a de agora. */
const INTERVALO_REMEDICAO_MS = 15_000;

// Quase todo resolvedor manda a pessoa para os Ajustes do sistema. Na volta, o
// app lock pedia digital de novo -- visto no aparelho em 2026-12-06: corrigir
// os 4 itens da home custava 4 biometrias. Mesmo mecanismo do share sheet
// (stores/appLock.ts), com janela curta: da para virar a chave e voltar; quem
// demora mais que isso volta a ver o bloqueio, como sempre.
const JANELA_AJUSTES_MS = 2 * 60_000;
function resolverSemRetrancar(resolver: () => void): void {
  suppressNextRelock(JANELA_AJUSTES_MS);
  resolver();
}

export function ProtectionStatusCard({ modoCrianca }: { modoCrianca: boolean }) {
  // O Modo Guarda muda o que este aparelho PRECISA ter ligado: a trava de tela
  // do antifurto usa a acessibilidade, e o detector e um service 24h que
  // depende da isencao de bateria. Sem ler isto, a home de um adulto com o
  // antifurto armado dizia "Protecao completa" com a acessibilidade desligada.
  const armado = useAntifurtoStore((s) => s.armed);
  // Alertas de zona (Geofencing API) dependem de "localizacao o tempo todo" em
  // QUALQUER perfil -- ver diagnostics.ts "zonesBackground".
  const zonasAtivas = useGeofenceStore((s) => s.fenceCount > 0);
  // "Sinal Alto": o adulto que ligou "Status do dispositivo" pode ser tocado e,
  // portanto, depende da notificacao em tela cheia -- ver diagnostics.ts "ringScreen".
  const { data: consents } = useConsents();
  const aceitaToque = !!consents?.some((c) => c.type === "DeviceStatus" && c.isActive);
  const { t } = useTranslation();
  const [diag, setDiag] = useState<Diagnostico | null>(null);

  // Re-mede logo apos um pedido de permissao de localizacao/notificacao (o
  // priming ou o botao do proprio item), em vez de esperar o proximo ciclo de 15s.
  const locNonce = useLocationGrantNonce((n) => n.nonce);
  const pushNonce = usePushGrantNonce((n) => n.nonce);

  const medir = useCallback(() => {
    diagnosticar({ modoCrianca, antifurtoArmado: armado, zonasAtivas, aceitaToque })
      .then(setDiag)
      .catch(() => setDiag(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modoCrianca, armado, zonasAtivas, aceitaToque, locNonce, pushNonce]);

  // Remede ao voltar do segundo plano E em intervalo fixo.
  //
  // O AppState sozinho nao bastava, e isso custou um diagnostico errado em
  // campo (2026-09-12): a acessibilidade foi desligada por fora com o app
  // aberto na frente, o app nunca foi para segundo plano, `medir()` nunca
  // re-rodou, e o painel continuou exibindo a medicao anterior -- "o servico
  // travou, desligue e ligue de novo" -- enquanto o estado real ja era
  // "nunca foi ligado". O texto mandava a pessoa mexer num interruptor que ela
  // encontraria desligado.
  //
  // Num painel cuja unica razao de existir e dizer a verdade sobre a protecao,
  // uma leitura velha e indistinguivel de uma leitura errada: quem le nao tem
  // como saber que esta vendo o passado. Estado de protecao muda por fora do
  // app (Ajustes do sistema, um servico que morre, o OEM matando o processo),
  // entao ele precisa ser RE-MEDIDO, nao lembrado.
  //
  // Mesmo tratamento que useTripSharingHealth ja recebia -- o defeito aqui era
  // eu ter corrigido a staleness num cartao e nao no outro.
  useEffect(() => {
    medir();
    let timer: ReturnType<typeof setInterval> | null = null;
    const iniciar = () => {
      if (timer === null) timer = setInterval(medir, INTERVALO_REMEDICAO_MS);
    };
    const parar = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    iniciar();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") {
        medir();
        iniciar();
      } else {
        // Em segundo plano nao ha ninguem lendo o painel; sondar so gastaria
        // bateria no aparelho da crianca, que e o que menos pode gastar.
        parar();
      }
    });
    return () => {
      parar();
      sub.remove();
    };
  }, [medir]);

  if (!diag) return null;

  const { nivel, problemas, oemAgressiva } = diag;
  const tom = tomDoNivel(nivel);
  const criticos = problemas.filter((p) => p.severidade === "critica").length;

  return (
    <Card className="mt-2 gap-3" style={{ borderColor: tom.cor, borderWidth: 1 }}>
      <View className="flex-row items-center gap-3">
        <View
          className="h-12 w-12 items-center justify-center rounded-2xl"
          style={{ backgroundColor: tom.fundo }}
        >
          <Ionicons name={ICONE[nivel]} size={24} color={tom.cor} />
        </View>
        <View className="flex-1">
          <Text variant="title" style={{ color: tom.texto }}>
            {t(`protection.level.${nivel}`)}
          </Text>
          <Text variant="caption" color="muted">
            {nivel === "completa"
              ? t("protection.allGood")
              : criticos > 0
                ? `${t("protection.pendingCount", { count: problemas.length })} — ${t("protection.pendingCritical", { count: criticos })}`
                : `${t("protection.pendingCount", { count: problemas.length })}.`}
          </Text>
        </View>
      </View>

      {problemas.length > 0 ? (
        <View className="gap-px overflow-hidden rounded-xl bg-border">
          {problemas.map((p) => (
            <Pressable
              key={p.id}
              onPress={p.resolver ? () => resolverSemRetrancar(p.resolver!) : undefined}
              disabled={!p.resolver}
              accessibilityRole={p.resolver ? "button" : "text"}
              accessibilityLabel={t(`protection.issue.${p.id}.title`)}
              className="flex-row items-center gap-3 bg-surface px-3 py-3 active:opacity-70"
            >
              <Ionicons
                name={p.severidade === "critica" ? "close-circle" : "alert-circle-outline"}
                size={18}
                color={p.severidade === "critica" ? colors.danger[500] : colors.warning[500]}
              />
              <View className="flex-1">
                <Text variant="body-strong">{t(`protection.issue.${p.id}.title`)}</Text>
                <Text variant="caption" color="muted">
                  {t(`protection.issue.${p.id}.body`)}
                </Text>
                {/* Instrucao literal do caminho na MIUI e afins — foi onde ate o
                    proprio fundador travou ao ativar a acessibilidade. */}
                {Platform.OS === "android" && (p.id === "hibernation" || p.id === "autostart" || (oemAgressiva && temDicaOem(p.id))) ? (
                  <Text variant="caption" style={{ color: colors.brand[500] }}>
                    {t(`protection.issue.${p.id}.oemHint`)}
                  </Text>
                ) : null}
              </View>
              {p.resolver ? (
                <Ionicons name="chevron-forward" size={16} color={colors["ink-subtle"]} />
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}

      {/* Celular da crianca com pendencia: o passo a passo (uma permissao por
          tela, na ordem que mais derruba protecao) e o caminho recomendado; a
          lista acima continua sendo a verdade medida. */}
      {modoCrianca && Platform.OS === "android" && pendingSteps(problemas.map((p) => p.id)).length > 0 ? (
        <Button
          label={t("childSetup.openWizard")}
          icon="list"
          variant="secondary"
          onPress={() => router.push("/child-setup" as never)}
        />
      ) : null}
    </Card>
  );
}

/** Só estes têm texto de caminho por fabricante; os demais caem no genérico. */
function temDicaOem(id: string): boolean {
  return (
    id === "accessibility" || id === "accessibilityDead" || id === "usageAccess" || id === "battery"
  );
}
