/**
 * "A localização deve estar disponível no mapa o tempo todo, a não ser que o
 * próprio membro desative dentro do WardYou" — decisão do fundador
 * (2026-09-13). O servidor já trata `LocationSharing` como default-ON (ver
 * `DEFAULT_ON_TYPES` em apps/api/src/services/consentService.ts); esta regra
 * é a metade do aparelho: decide se a tarefa de presença (relatar posição
 * fora de viagem, com o app fechado) deve estar rodando agora.
 *
 * Pura e testável de propósito — separada do módulo nativo pelo mesmo motivo
 * de tripDeliveryRules.ts: o runner de teste do Node não resolve o alias
 * `@/`, e mantém a decisão auditável sem precisar de um aparelho.
 */

export type PresenceLocationPermission = "always" | "foreground" | "denied" | null;

export interface PresenceTrackingInputs {
  /** Sessão autenticada e não é o build de mocks (useMocks). */
  enabled: boolean;
  /** Autoconsentimento do próprio dono do aparelho para LocationSharing — já
   *  vem default-ON do servidor até a pessoa desligar explicitamente (ver
   *  hasActiveUserConsent). */
  consentActive: boolean;
  /** Nível real da permissão do SO. `null` = ainda não lido (não decide nada
   *  nesse instante — trata como "não iniciar" até medir, nunca assume). */
  permission: PresenceLocationPermission;
  /** Há alguma viagem compartilhada ativa para este usuário agora? */
  hasActiveTrip: boolean;
}

/**
 * Deve a tarefa de localização de presença estar rodando agora?
 *
 * Quatro portões, todos obrigatórios:
 * - `enabled`: sessão de verdade, não o build de demonstração.
 * - `consentActive`: o próprio membro não desligou "Compartilhar
 *   localização" — é o ÚNICO jeito de desarmar isto (ver o pedido do
 *   fundador). Quando o servidor devolve o consentimento default (nunca
 *   decidiu), isto já chega `true` daqui.
 * - `permission === "always"`: sem "permitir o tempo todo" o SO descarta a
 *   entrega em segundo plano de qualquer jeito — iniciar a tarefa sem isso
 *   só fabricaria a aparência de rastreamento sem nenhuma entrega, o mesmo
 *   defeito já documentado em tripLocationTracking.native.ts para a
 *   transmissão de viagem. Pedir a permissão não é papel desta regra nem da
 *   tarefa: a tela de consentimento (`app/consents.tsx`) já pede no momento
 *   em que o usuário liga o toggle, e já mostra o aviso quando a permissão
 *   do SO ficou para trás — reaproveitado, não duplicado.
 * - `!hasActiveTrip`: enquanto há viagem ativa, a transmissão de viagem
 *   (cadência de 10s) já cobre a mesma posição com folga — ver o comentário
 *   de coexistência em usePresenceLocationBroadcast.ts.
 */
export function shouldRunPresenceTracking(inputs: PresenceTrackingInputs): boolean {
  return (
    inputs.enabled &&
    inputs.consentActive &&
    inputs.permission === "always" &&
    !inputs.hasActiveTrip
  );
}
