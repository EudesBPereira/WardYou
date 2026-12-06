/**
 * Sugestao de apps essenciais para liberar logo depois de aprovar uma crianca.
 *
 * O modelo e firewall/default-deny: sem isto, o celular dela bloqueia TUDO. A
 * lista vem dos apps que o aparelho reportou; aqui so se descobre, por pacote
 * e categoria, quais parecem essenciais. E SUGESTAO -- o responsavel marca e
 * confirma. Pacotes que nao reconhecemos nunca vem pre-marcados.
 */
export type EssentialGroup = "phone" | "messages" | "school" | "maps" | "camera";

interface Candidate {
  appPackageName: string;
  appCategory?: string | null;
}

const MESSAGES = new Set([
  "com.whatsapp",
  "com.whatsapp.w4b",
  "org.telegram.messenger",
  "org.thoughtcrime.securesms",
  "com.google.android.apps.messaging",
  "com.android.mms",
  "com.samsung.android.messaging",
  "com.miui.mms",
  "com.facebook.orca",
]);

const MAPS = new Set([
  "com.google.android.apps.maps",
  "com.waze",
  "com.here.app.maps",
  "com.sec.android.app.maps",
]);

const SCHOOL = new Set([
  "com.google.android.apps.classroom",
  "com.microsoft.teams",
  "us.zoom.videomeetings",
  "com.google.android.apps.tachyon",
  "com.google.android.apps.meetings",
]);

export function essentialGroup(app: Candidate): EssentialGroup | null {
  const pkg = app.appPackageName.toLowerCase();
  if (MESSAGES.has(pkg)) return "messages";
  if (MAPS.has(pkg)) return "maps";
  if (SCHOOL.has(pkg) || app.appCategory === "Education") return "school";
  // discador e contatos de qualquer fabricante (com.samsung.android.dialer,
  // com.google.android.dialer, com.android.contacts...)
  if (/(^|\.)(dialer|contacts|incallui)(\.|$)/.test(pkg)) return "phone";
  // camera so quando o ULTIMO segmento diz camera -- evita casar "cameraplus" de terceiros
  if (/(^|\.)camera$/.test(pkg)) return "camera";
  return null;
}
