/**
 * Tab screens are always mounted: a notification that opens one must use
 * `openTab`, never a plain `navigate` (see services/navigation/openTab.ts).
 */
const TAB_ROUTES = new Set(["/(tabs)", "/family", "/trips", "/tasks", "/sos"]);
export const isTabRoute = (route: string): boolean => TAB_ROUTES.has(route);

/**
 * Which screen a tapped notification opens, by its `data.type` (see every
 * pushToUser(s) call in apps/api). Null = just bring the app to the front.
 * Pure on purpose: a type missing here fails silently on a real phone.
 */
export function routeForPush(data: Record<string, unknown> | undefined): string | null {
  const type = data?.type;
  const id = (key: string) => {
    const v = data?.[key];
    return typeof v === "string" && /^[\w-]+$/.test(v) ? v : null;
  };
  const childUserId = id("childUserId");
  const elderUserId = id("elderUserId");
  const tripId = id("travelGroupId");

  switch (type) {
    case "sos":
    case "sos_acknowledged":
      return "/sos";
    case "family-join":
    case "membership-approved":
    case "member-role-changed":
    case "member-account-deleted":
    case "family-dissolved":
    case "family-removed":
    case "family-left":
      return "/family";
    // Pedidos de tempo extra e tarefas concluidas moram na home do responsavel
    // ("Aguardando voce"); alertas de protecao/silencio tambem aparecem no hero.
    // Na crianca e no idoso, a home e a tela da resposta/remedio/check-in.
    case "extra-time":
    case "extra-time-decided":
    case "task-completion":
    case "task-reviewed":
    case "protection-off":
    case "parental-disabled":
    case "child-silent":
    case "app-access-decided":
    case "elder-medication":
    case "elder-check-in-reminder":
      return "/(tabs)";
    case "task-created":
      return "/tasks";
    // App novo no aparelho da crianca: direto para a lista de apps dela, onde
    // o responsavel libera ou mantem bloqueado.
    case "new-app":
      return childUserId ? `/parental/${childUserId}/apps` : "/(tabs)";
    // Pedido de um app: a tela da crianca tem o "liberar / recusar".
    case "app-access":
      return childUserId ? `/parental/${childUserId}` : "/(tabs)";
    // A crianca usou um codigo de liberacao sem internet: a tela dela mostra o estado.
    case "offline-release":
      return childUserId ? `/parental/${childUserId}` : "/(tabs)";
    case "elder-check-in":
    case "elder-inactivity":
      return elderUserId ? `/elder/${elderUserId}` : "/elder";
    case "trip":
      return tripId ? `/trips/${tripId}` : "/trips";
    // Chegou/saiu de uma zona, ligou/desligou a localizacao: o mapa mostra.
    case "zone":
    case "location-sharing":
      return "/family-map";
    default:
      return null;
  }
}
