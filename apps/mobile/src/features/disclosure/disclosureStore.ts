import { create } from "zustand";
import { storage } from "@/lib/storage";
import { hasApi, useMocks } from "@/lib/env";
import { apiClient } from "@/services/api/client";
import { useSession } from "@/stores/session";
import {
  acceptCovers,
  markSynced,
  parseAccept,
  serializeAccept,
  storageKeyFor,
  type DisclosureKind,
  type ScreenKind,
} from "./disclosureRules";

interface Pending {
  kind: ScreenKind;
  resolve: (agreed: boolean) => void;
}

interface DisclosureState {
  /** A tela que esta na frente agora (a `DisclosureHost` desenha esta). */
  current: Pending | null;
  /** Chamado pelos botoes da tela. `false` = "Agora não" / voltar / fora. */
  settle: (agreed: boolean) => void;
}

/** Fila: duas chamadas quase simultaneas (ex.: o cartao e o assistente) nao
 *  empilham duas telas cheias nem perdem uma delas. */
const queue: Pending[] = [];

function pump(): void {
  const { current } = useDisclosureStore.getState();
  if (current || queue.length === 0) return;
  useDisclosureStore.setState({ current: queue.shift() ?? null });
}

export const useDisclosureStore = create<DisclosureState>(() => ({
  current: null,
  settle: (agreed) => {
    const { current } = useDisclosureStore.getState();
    if (!current) return;
    useDisclosureStore.setState({ current: null });
    current.resolve(agreed);
    pump();
  },
}));

/** Mostra a tela cheia e espera a decisao. Sem aceite gravado. */
export function showScreen(kind: ScreenKind): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    queue.push({ kind, resolve });
    pump();
  });
}

/** O aceite gravado cobre o texto ATUAL desta divulgacao? */
export async function isDisclosureAccepted(kind: DisclosureKind): Promise<boolean> {
  try {
    return acceptCovers(kind, parseAccept(await storage.getItem(storageKeyFor(kind))));
  } catch {
    return false;
  }
}

/**
 * Garante que a pessoa viu e aceitou esta divulgacao ANTES de quem chama abrir
 * o pedido do sistema. Resolve `true` so com acao afirmativa ("Concordo e
 * continuar") -- voltar, tocar fora ou "Agora não" resolvem `false`, e quem
 * chama simplesmente NAO abre o pedido (recusar nao quebra nada).
 *
 * Aceite ja gravado na versao atual do texto: resolve `true` sem mostrar nada.
 * O aceite fica no aparelho (versao do texto + instante); a Play pede que a
 * tela exista e que o aceite seja afirmativo, nao que va para o servidor.
 */
export async function ensureDisclosure(kind: DisclosureKind): Promise<boolean> {
  if (await isDisclosureAccepted(kind)) {
    void syncDisclosure(kind);
    return true;
  }
  const agreed = await showScreen(kind);
  if (agreed) {
    try {
      await storage.setItem(storageKeyFor(kind), serializeAccept(kind));
    } catch {
      /* gravar e best-effort: o pedido segue, e na proxima a tela reaparece */
    }
    void syncDisclosure(kind);
  }
  return agreed;
}

/**
 * Leva o aceite gravado no aparelho para o servidor (user_consents tipo
 * PermissionDisclosure). A Play nao exige, mas a LGPD poe no controlador o
 * onus de provar o consentimento (art. 8 par. 2) e o registro do aparelho some
 * ao desinstalar. Nunca bloqueia o fluxo: sem rede, sem sessao ou com erro,
 * fica sem a marca `s` e vai na proxima vez que o recurso chamar
 * `ensureDisclosure`.
 */
async function syncDisclosure(kind: DisclosureKind): Promise<void> {
  if (!hasApi || useMocks || useSession.getState().status !== "authenticated") return;
  try {
    const key = storageKeyFor(kind);
    const rec = parseAccept(await storage.getItem(key));
    if (!rec || rec.s || !acceptCovers(kind, rec)) return;
    await apiClient.post("/api/v1/consents/disclosures", { kind, version: rec.v });
    await storage.setItem(key, markSynced(rec));
  } catch {
    /* proxima tentativa no proximo ensureDisclosure */
  }
}
