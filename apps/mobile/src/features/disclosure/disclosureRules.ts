/**
 * Regras PURAS da divulgacao em destaque (E2). Sem React, sem storage, sem
 * modulo nativo -- o runner de teste do Node nao resolve o alias `@/`, e a
 * decisao "o aceite vale?" precisa ser auditavel sem aparelho.
 *
 * A Google Play exige (politica de Accessibility API, de localizacao em segundo
 * plano e de dados do usuario) uma tela PROPRIA, no fluxo normal do app, antes
 * do pedido do sistema, com acao afirmativa. Este modulo define quais telas
 * existem e quando um aceite gravado deixa de valer.
 */

/** Divulgacoes que exigem ACEITE. Cada uma tem texto proprio nos 4 idiomas
 *  (`disclosure.<kind>.*`) -- reaproveitar o texto de outro recurso confunde:
 *  quem arma o Modo Guarda pode nem ter criancas. */
export type DisclosureKind =
  /** Acessibilidade no aparelho da CRIANCA (controle parental). */
  | "accessibility"
  /** Acesso de uso + lista de apps instalados (o tempo por app e a lista saem
   *  do aparelho para o responsavel). */
  | "usageAccess"
  /** Localizacao "o tempo todo" (segundo plano). Lista TODOS os recursos. */
  | "backgroundLocation"
  /** Device Admin no aparelho da CRIANCA (impedir desinstalacao + travar tela). */
  | "deviceAdmin"
  /** Device Admin do Modo Guarda (antifurto) num aparelho ADULTO. Texto
   *  separado do parental, de proposito. */
  | "antifurtoDeviceAdmin";

/** Telas que ensinam, sem pedir aceite e sem gravar nada. */
export type GuideKind = "restrictedSettings";

/** Telas de "priming": explicam ANTES do pedido do sistema. Nao sao divulgacao
 *  exigida pela Play, entao nao gravam aceite -- so impedem o pedido a frio. */
export type PrimingKind = "pushPriming" | "locationPriming";

export type ScreenKind = DisclosureKind | GuideKind | PrimingKind;

/**
 * Versao do TEXTO de cada divulgacao. Subir o numero quando o texto mudar de
 * forma que altere o que a pessoa concordou: o aceite antigo deixa de valer e
 * a tela reaparece.
 */
export const DISCLOSURE_VERSION: Record<DisclosureKind, number> = {
  accessibility: 1,
  usageAccess: 1,
  backgroundLocation: 1,
  deviceAdmin: 1,
  antifurtoDeviceAdmin: 1,
};

export interface AcceptRecord {
  /** Versao do texto aceito. */
  v: number;
  /** ISO-8601 do aceite (auditoria local). */
  at: string;
  /** O servidor ja registrou este aceite (POST /consents/disclosures). Ausente
   *  = falta enviar; o app tenta de novo na proxima vez que o recurso pedir. */
  s?: boolean;
}

export function isDisclosureKind(kind: ScreenKind): kind is DisclosureKind {
  return kind in DISCLOSURE_VERSION;
}

export function storageKeyFor(kind: DisclosureKind): string {
  return `wardyou_disclosure_${kind}`;
}

export function serializeAccept(kind: DisclosureKind, now: Date = new Date()): string {
  const rec: AcceptRecord = { v: DISCLOSURE_VERSION[kind], at: now.toISOString() };
  return JSON.stringify(rec);
}

/** O mesmo aceite, marcado como registrado no servidor. */
export function markSynced(rec: AcceptRecord): string {
  const out: AcceptRecord = { v: rec.v, at: rec.at, s: true };
  return JSON.stringify(out);
}

/** Le o que esta gravado; qualquer coisa fora do formato = nao aceitou. */
export function parseAccept(raw: string | null | undefined): AcceptRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AcceptRecord>;
    if (typeof parsed.v !== "number" || typeof parsed.at !== "string") return null;
    return parsed.s === true ? { v: parsed.v, at: parsed.at, s: true } : { v: parsed.v, at: parsed.at };
  } catch {
    return null;
  }
}

/** O aceite gravado cobre o texto ATUAL? Texto mais novo = pergunta de novo. */
export function acceptCovers(kind: DisclosureKind, rec: AcceptRecord | null): boolean {
  return rec !== null && rec.v >= DISCLOSURE_VERSION[kind];
}

/**
 * Android 13+ (API 33) bloqueia a acessibilidade de apps instalados FORA da
 * Play ("Configuracao restrita"). Nao ha API para saber se este e o caso, so a
 * versao do sistema -- por isso o guia fala "se a opcao aparecer cinza" e nunca
 * afirma que e.
 */
export const RESTRICTED_SETTINGS_API = 33;

export function mayHaveRestrictedSettings(platform: string, version: string | number): boolean {
  if (platform !== "android") return false;
  const api = typeof version === "number" ? version : Number.parseInt(version, 10);
  return Number.isFinite(api) && api >= RESTRICTED_SETTINGS_API;
}
