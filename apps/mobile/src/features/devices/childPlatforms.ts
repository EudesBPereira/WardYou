/**
 * Plataforma dos aparelhos de cada membro, para o responsavel saber se o
 * celular de uma crianca e um iPhone. Sem React e sem react-native: testavel
 * isolado (ver childPlatforms.test.ts).
 *
 * Por que existe: no iPhone o WardYou NAO bloqueia apps nem limita tempo de tela
 * (o modulo `app-block` e Android-only). Um iPhone de crianca pareado ficaria
 * sem nenhuma protecao parental, e a tela do responsavel -- que diz "Protecao
 * ativa" ou "SEM protecao" a partir do heartbeat do Android -- nao pode deixar
 * o pai concluir que esta tudo coberto. Mesma logica do cartao de protecao
 * (CLAUDE.md, "recurso que depende de permissao tem que se declarar").
 */

/** Como `devices.Platform` chega da API (ver deviceService.normalizePlatform):
 *  "Android" | "iOS" | "Windows" | "MacCatalyst". */
export function isIosDevicePlatform(platform: string | null | undefined): boolean {
  return (platform ?? "").trim().toLowerCase() === "ios";
}

export function isAndroidDevicePlatform(platform: string | null | undefined): boolean {
  return (platform ?? "").trim().toLowerCase() === "android";
}

export interface DevicePlatformRow {
  userId: string;
  platform: string | null | undefined;
}

export interface MemberPlatformInfo {
  /** Tem ao menos um aparelho ativo iOS. */
  ios: boolean;
  /** Tem ao menos um aparelho ativo Android (o unico onde ha enforcement). */
  android: boolean;
  /** So iPhone: nao ha NENHUM aparelho Android que possa estar protegido. */
  iosOnly: boolean;
}

/** `userId` -> plataformas dos aparelhos. Membros sem aparelho registrado nao
 *  aparecem (o aparelho so e registrado depois do push/permissao): ausencia nao
 *  e prova de Android, so de "nao sabemos". */
export function summarizeMemberPlatforms(rows: readonly DevicePlatformRow[]): Map<string, MemberPlatformInfo> {
  const out = new Map<string, MemberPlatformInfo>();
  for (const r of rows) {
    const cur = out.get(r.userId) ?? { ios: false, android: false, iosOnly: false };
    if (isIosDevicePlatform(r.platform)) cur.ios = true;
    if (isAndroidDevicePlatform(r.platform)) cur.android = true;
    cur.iosOnly = cur.ios && !cur.android;
    out.set(r.userId, cur);
  }
  return out;
}
