// Numeros de emergencia por pais. Logica PURA (sem React Native / expo) para
// poder ser testada em Node puro.
//
// Um numero de emergencia errado num app de seguranca e um defeito grave: so
// entra aqui pais cujo numero e certo. Pais fora da tabela caem em 112, que e
// o numero de emergencia dos padroes GSM/3GPP e funciona na maioria das redes
// moveis do mundo (a rede encaminha para o servico local).

export type EmergencyService = "general" | "police" | "samu" | "fire";

export interface EmergencyNumber {
  number: string;
  service: EmergencyService;
}

export interface EmergencyInfo {
  /** Codigo ISO 3166-1 alfa-2 usado (ou null se o aparelho nao informou). */
  region: string | null;
  /** Numeros a mostrar, o primeiro e o "principal" (o do botao grande). */
  numbers: EmergencyNumber[];
  /** O numero que o botao de ligar disca. */
  primary: string;
  /** true = pais nao esta na tabela; usamos 112. */
  isFallback: boolean;
}

const g = (number: string): EmergencyNumber => ({ number, service: "general" });
const police = (number: string): EmergencyNumber => ({ number, service: "police" });
const samu = (number: string): EmergencyNumber => ({ number, service: "samu" });
const fire = (number: string): EmergencyNumber => ({ number, service: "fire" });

export const FALLBACK_EMERGENCY_NUMBER = "112";

// Uniao Europeia + EEE + Suica: 112 e o numero unico (Suica: 112 funciona alem
// de 117/118/144). Franca tem entrada propria abaixo.
const EU_112 = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "DE", "GR", "HU", "IT",
  "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  "IS", "LI", "NO", "CH",
] as const;

// 911 unico: EUA e territorios, Canada, Mexico, Argentina, Equador, Costa Rica,
// Republica Dominicana, Panama.
const N_911 = ["US", "PR", "GU", "VI", "AS", "MP", "CA", "MX", "AR", "EC", "CR", "DO", "PA"] as const;

const TABLE: Record<string, EmergencyNumber[]> = {
  BR: [police("190"), samu("192"), fire("193")],
  FR: [g("112"), samu("15"), police("17"), fire("18")],
  GB: [g("999"), g("112")],
  GG: [g("999"), g("112")],
  JE: [g("999"), g("112")],
  IM: [g("999"), g("112")],
  IE: [g("112"), g("999")],
  AU: [g("000"), g("112")],
  NZ: [g("111")],
  CO: [g("123")],
  CL: [police("133"), samu("131"), fire("132")],
  JP: [police("110"), g("119")],
  IN: [g("112")],
  ZA: [g("112")],
};

for (const r of EU_112) TABLE[r] = [g("112")];
for (const r of N_911) TABLE[r] = [g("911")];

/** Normaliza o codigo de regiao do aparelho ("br", " BR ", null) para "BR" ou null. */
export function normalizeRegion(regionCode: string | null | undefined): string | null {
  const r = (regionCode ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(r) ? r : null;
}

/** Numeros de emergencia do pais; 112 quando o pais e desconhecido. */
export function emergencyForRegion(regionCode: string | null | undefined): EmergencyInfo {
  const region = normalizeRegion(regionCode);
  const entry = region ? TABLE[region] : undefined;
  if (!entry) {
    return {
      region,
      numbers: [g(FALLBACK_EMERGENCY_NUMBER)],
      primary: FALLBACK_EMERGENCY_NUMBER,
      isFallback: true,
    };
  }
  return { region, numbers: entry, primary: entry[0].number, isFallback: false };
}

/**
 * Lista falada, ex.: "190 (Policia), 192 (SAMU) ou 193 (Bombeiros)", "911",
 * "999 ou 112". Numero "geral" vai sem rotulo. `or` e a palavra "ou" do idioma.
 */
export function formatEmergencyList(
  numbers: EmergencyNumber[],
  label: (service: EmergencyService) => string,
  or: string,
): string {
  const parts = numbers.map((n) => (n.service === "general" ? n.number : `${n.number} (${label(n.service)})`));
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} ${or} ${parts[parts.length - 1]}`;
}

/** Valor seguro para `tel:` (so digitos). */
export function emergencyTelUrl(number: string): string {
  return `tel:${number.replace(/[^0-9]/g, "")}`;
}
