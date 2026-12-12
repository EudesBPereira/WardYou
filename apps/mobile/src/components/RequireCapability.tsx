import type { ReactNode } from "react";
import { Redirect, type Href } from "expo-router";

/**
 * Guarda de ROTA para telas que so fazem sentido onde o recurso existe (ver
 * lib/platformCapabilities.ts). Esconder o link nao basta: a tela tambem abre
 * por deep link e por toque numa notificacao (ex.: push "new-app" leva a
 * /parental/<id>/apps). Sem o recurso, redireciona em vez de mostrar uma tela
 * morta.
 *
 * `enabled` e uma constante de modulo (Platform.OS nao muda), entao o `Redirect`
 * decide no primeiro render -- sem flash e sem hooks condicionais: o conteudo
 * (e seus hooks) so e montado quando `enabled`.
 */
export function RequireCapability({
  enabled,
  redirectTo,
  children,
}: {
  enabled: boolean;
  redirectTo: Href;
  children: ReactNode;
}) {
  if (!enabled) return <Redirect href={redirectTo} />;
  return <>{children}</>;
}
