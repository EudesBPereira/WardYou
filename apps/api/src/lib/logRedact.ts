/** Substitui o valor de parametros sensiveis da query por [redacted]. */
export function redactUrl(url: string): string {
  return url.replace(/([?&](?:token|code|state|password)=)[^&]*/gi, "$1[redacted]");
}
