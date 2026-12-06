import { create } from "zustand";

/**
 * "Pedro viu e esta indo": quem aciona o SOS descobre pelo push
 * `sos_acknowledged` (data { sosId, byUserId, byName }). /sos/active pode nao
 * devolver mais o alerta depois do reconhecimento, entao guardamos aqui, so em
 * memoria, o que o push disse para a tela de SOS exibir.
 */
interface SosAck {
  byUserId: string | null;
  byName: string | null;
  at: number;
}

interface SosAckState {
  acks: Record<string, SosAck>;
  record: (sosId: string, byUserId: string | null, byName: string | null) => void;
  /** SOS encerrado/expirado: esquece o reconhecimento. */
  clear: (sosId: string) => void;
}

export const useSosAckStore = create<SosAckState>((set) => ({
  acks: {},
  record: (sosId, byUserId, byName) =>
    set((s) => ({ acks: { ...s.acks, [sosId]: { byUserId, byName, at: Date.now() } } })),
  clear: (sosId) =>
    set((s) => {
      if (!(sosId in s.acks)) return s;
      const { [sosId]: _removed, ...rest } = s.acks;
      return { acks: rest };
    }),
}));

/**
 * Interpreta o `data` de um push de SOS. Aceita o contrato novo
 * (`type: "sos_acknowledged"`) e o formato anterior do servidor
 * (`type: "sos"` + `status: "acknowledged"`). Devolve true se era um
 * reconhecimento.
 */
export function handleSosAckPush(data: Record<string, unknown> | undefined | null): boolean {
  if (!data) return false;
  const type = typeof data.type === "string" ? data.type : "";
  const isAck = type === "sos_acknowledged" || (type === "sos" && data.status === "acknowledged");
  if (!isAck) return false;
  const sosId = typeof data.sosId === "string" ? data.sosId : null;
  if (!sosId) return true;
  useSosAckStore
    .getState()
    .record(
      sosId,
      typeof data.byUserId === "string" ? data.byUserId : null,
      typeof data.byName === "string" ? data.byName : null,
    );
  return true;
}
