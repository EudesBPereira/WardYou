import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  JWT_ISSUER: z.string().default("WardYou"),
  JWT_AUDIENCE: z.string().default("WardYou.App"),
  ACCESS_TOKEN_MINUTES: z.coerce.number().default(15),
  REFRESH_TOKEN_DAYS: z.coerce.number().default(30),
  PORT: z.coerce.number().default(3000),
  CORS_ORIGIN: z.string().default("http://localhost:8081"),
  // Google OAuth (web client — reused from the legacy .NET ExternalAuthentication).
  // Server-side auth-code flow: the app opens /external/google/start in a browser,
  // we redirect to Google, Google calls back /external/google/complete, and we
  // hand a one-time code back to the app via the wardyou:// deep link.
  GOOGLE_OAUTH_CLIENT_ID: z.string().optional(),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().optional(),
  // Where the OAuth flow is allowed to hand the one-time auth code back to.
  // This MUST stay an explicit allowlist: redirecting to a caller-supplied URL
  // would be an open redirect that leaks the code to whoever asked. Native uses
  // the wardyou:// deep link; the web build needs a real http origin (a browser
  // cannot open wardyou://, which is why web sign-in used to hang forever).
  OAUTH_REDIRECT_ALLOWLIST: z
    .string()
    .default("wardyou://auth/callback,http://localhost:8081/auth-callback"),
  // Public base URL of THIS api, used to build the Google redirect_uri. Must match
  // an "Authorized redirect URI" registered on the Google OAuth client. When unset,
  // it is derived from the incoming request (proto+host).
  PUBLIC_API_URL: z.string().optional(),
  // Base do link de convite. Sem valor, cai para `${PUBLIC_API_URL}/join`, que
  // serve a landing da propria API — o link funciona sem depender de DNS de
  // dominio proprio. Apontar para `https://app.wardyou.com/join` quando o
  // dominio subir (exige assetlinks.json/AASA para o App Link verificar).
  INVITE_BASE_URL: z.string().optional(),
  // Azure Communication Services Email — powers the password-reset email. When
  // unset, the reset link is logged instead of sent (dev fallback).
  ACS_CONNECTION_STRING: z.string().optional(),
  MAIL_FROM: z.string().optional(),
  // Quantos proxies confiaveis ha entre o cliente e a API (Fastify `trustProxy`).
  // Container Apps: o ingress (Envoy) e 1 salto. Com Front Door/WAF na frente, 2.
  // Errar para MAIS aceita IP forjado no X-Forwarded-For; para MENOS grava o IP do
  // proxy. 0 = nao confia em nenhum cabecalho (dev local sem proxy).
  // APNs (push no iOS), token-based auth com chave .p8. Tudo opcional: sem
  // APNS_KEY_ID + APNS_TEAM_ID + (APNS_KEY_P8 | APNS_KEY_PATH) os envios para iOS
  // sao pulados (1 aviso no log) e /health mostra pushProviders.apns=disabled.
  // lib/apns.ts le process.env direto (como o fcm.ts); aqui so se valida o formato.
  APNS_KEY_ID: z.string().optional(),
  APNS_TEAM_ID: z.string().optional(),
  APNS_KEY_P8: z.string().optional(), // PEM (com \n literais) ou base64 do PEM
  APNS_KEY_PATH: z.string().optional(),
  APNS_ENV: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["production", "sandbox"]).optional()),
  APNS_TOPIC: z.string().default("com.wardyou.app"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  // Cadastros por rede de origem (IPv4 ou /64) por hora. O QA sobe isto: as
  // baterias e2e cadastram dezenas de contas da mesma maquina.
  REGISTRATIONS_PER_NETWORK_HOUR: z.coerce.number().int().min(1).default(60),
});

export const env = schema.parse(process.env);
export type Env = z.infer<typeof schema>;
