import { useCallback } from "react";
import { apiClient } from "@/services/api/client";
import type { SosEventDto } from "@/services/api/types";
import { getBatteryPercent, getPositionSafe, getRecentPosition, watchPosition, type Coords } from "@/services/location/locationService";
import { useTriggerSos } from "./queries";

// Quanto o alerta espera pelo GPS antes de sair sem ele. Curto de proposito: a
// posicao enriquece o alerta, o alerta e que e a obrigacao.
const LOCATION_HEADSTART_MS = 2500;
const LATE_FIX_MS = 10 * 60_000;

const within = <T,>(p: Promise<T | null>, ms: number) =>
  Promise.race([p.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

/** O pedido de posicao do Android desiste em ~30s. Dai em diante, escuta o GPS
 *  ate o primeiro sinal, por no maximo 10 min. */
async function lateFix(fix: Promise<Coords | null>): Promise<Coords | null> {
  const first = await fix;
  if (first) return first;
  return new Promise((resolve) => {
    let done = false;
    let stop: (() => void) | null = null;
    const end = (c: Coords | null) => {
      done = true;
      clearTimeout(timer);
      stop?.();
      resolve(c);
    };
    const timer = setTimeout(() => end(null), LATE_FIX_MS);
    watchPosition((c) => end(c))
      .then((s) => {
        if (done) s?.();
        else stop = s;
      })
      .catch(() => end(null));
  });
}

/**
 * Dispara o SOS (aba SOS e home do idoso).
 *
 * O alerta tem que SAIR, aconteca o que acontecer com o GPS: um fix demora mais
 * justamente dentro de casa ou de um carro em movimento. Ordem: espera 2,5s por
 * um fix; sem ele, usa a posicao que o aparelho ja tinha ha pouco; sem ela, vai
 * sem lugar. Em qualquer dos dois ultimos casos o fix que chegar depois e
 * anexado ao proprio SOS -- em 2026-12-21 um idoso pediu ajuda e o cuidador
 * recebeu o alerta sem posicao nenhuma, porque o fix tardio ia so para o mapa.
 */
export function useFireSos() {
  const trigger = useTriggerSos();
  const { mutateAsync } = trigger;
  const fire = useCallback(
    async (familyId: string | undefined): Promise<SosEventDto> => {
      const fix = getPositionSafe();
      const quick = await within(fix, LOCATION_HEADSTART_MS);
      const [pos, battery] = await Promise.all([
        quick ?? within(getRecentPosition(), 400),
        within(getBatteryPercent(), 400),
      ]);
      const sos = await mutateAsync({
        familyId,
        latitude: pos?.latitude,
        longitude: pos?.longitude,
        sendLocation: !!pos,
        ...(battery != null && battery >= 0 && battery <= 100 ? { batteryLevel: Math.round(battery) } : {}),
      });
      if (!quick && sos?.id) {
        void lateFix(fix)
          .then(
            (late) =>
              late &&
              apiClient.post(`/api/v1/sos/${sos.id}/location`, {
                latitude: late.latitude,
                longitude: late.longitude,
                accuracy: late.accuracy ?? null,
                at: Date.now(),
              }),
          )
          .catch(() => {});
      }
      return sos;
    },
    [mutateAsync],
  );
  // failureCount > 0 com o pedido ainda pendente = sem rede, reenviando.
  return { fire, isPending: trigger.isPending, retrying: trigger.isPending && trigger.failureCount > 0 };
}
