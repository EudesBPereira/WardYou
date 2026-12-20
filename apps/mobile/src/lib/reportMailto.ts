// Monta o link `mailto:` do "Reportar problema". Funcao PURA (sem imports) para
// poder ser testada direto pelo node:test -- ver reportMailto.test.ts.
//
// Privacidade: o corpo leva SO diagnostico nao sensivel (versao do app, SO,
// modelo do aparelho, idioma, papel). Quem chama nao deve passar e-mail, nome,
// localizacao, tokens nem IDs; `buildDiagnosticsLines` recebe so campos fixos
// de proposito, entao nao ha como um deles entrar por engano.

export interface DiagnosticsInput {
  appVersion: string;
  os: string;
  device: string | null;
  language: string;
  role: string;
}

export interface DiagnosticsLabels {
  appVersion: string;
  os: string;
  device: string;
  language: string;
  role: string;
}

export function buildDiagnosticsLines(d: DiagnosticsInput, labels: DiagnosticsLabels): string[] {
  const lines = [`${labels.appVersion}: ${d.appVersion}`, `${labels.os}: ${d.os}`];
  if (d.device) lines.push(`${labels.device}: ${d.device}`);
  lines.push(`${labels.language}: ${d.language}`, `${labels.role}: ${d.role}`);
  return lines;
}

export function buildMailto(to: string, subject: string, body: string): string {
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
