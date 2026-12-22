/**
 * Registro de acesso (Marco Civil da Internet, art. 15): IP + porta de origem +
 * data/hora de cada acesso. A data/hora e o `CreatedAt` da linha de auditoria;
 * aqui sai o resto.
 */

export interface ClientAccess {
  ip: string;
  /** Porta logica de origem. `null` quando o proxy nao a repassa (o normal atras
   *  de um proxy L7: o cabecalho padrao `X-Forwarded-For` so carrega o IP). */
  port: number | null;
  /** `X-Forwarded-For` bruto (cortado), so como evidencia de calibragem do
   *  `trustProxy`: mostra a cadeia que o servidor viu. NAO e confiavel. */
  forwardedFor: string | null;
}

/** "1.2.3.4:5678" -> {ip, port}; "[::1]:80" -> {ip:"::1", port:80}; IP puro -> port null. */
export function splitIpAndPort(raw: string): { ip: string; port: number | null } {
  const v = raw.trim();
  const bracket = /^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(v);
  if (bracket) return { ip: bracket[1], port: toPort(bracket[2]) };
  // IPv4 com porta (um unico ":"). IPv6 sem colchetes tem varios ":" e nao tem porta.
  const v4 = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(v);
  if (v4) return { ip: v4[1], port: toPort(v4[2]) };
  return { ip: v, port: null };
}

function toPort(s: string | undefined): number | null {
  if (!s) return null;
  const n = Number(s);
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : null;
}

/**
 * `request.ip` ja vem resolvido pelo Fastify segundo `trustProxy` (N saltos a
 * partir da direita do X-Forwarded-For — o que o cliente escreve a esquerda nao
 * conta). A porta so e lida do salto confiavel, nunca de uma entrada qualquer.
 */
export function clientAccess(request: {
  ip: string;
  ips?: string[];
  headers: Record<string, string | string[] | undefined>;
}): ClientAccess {
  const xff = request.headers["x-forwarded-for"];
  const forwardedFor = (Array.isArray(xff) ? xff.join(", ") : xff)?.slice(0, 200) ?? null;
  const { ip, port } = splitIpAndPort(request.ip);
  // Proxies que anexam "ip:porta" (ex.: Application Gateway) fazem o Fastify
  // entregar o IP sem a porta; recupera-a da ultima entrada do cabecalho, e so
  // quando essa entrada e o proprio IP resolvido.
  let resolvedPort = port;
  if (resolvedPort === null && forwardedFor) {
    const last = forwardedFor.split(",").pop() ?? "";
    const parsed = splitIpAndPort(last);
    if (parsed.ip === ip) resolvedPort = parsed.port;
  }
  return { ip, port: resolvedPort, forwardedFor };
}

/**
 * Chave de limite por REDE de origem. IPv4: o proprio endereco. IPv6: o prefixo
 * /64, porque um unico assinante recebe um /64 inteiro e trocaria de endereco a
 * cada pedido para fugir do limite. IPv4 mapeado em IPv6 volta a ser IPv4.
 */
export function networkKey(rawIp: string): string {
  const { ip } = splitIpAndPort(rawIp);
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) return mapped[1];
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":") + "::/64";
}

/** Pedaco de metadata de auditoria para mesclar no `metadata` do writeAudit. */
export function accessMetadata(request: Parameters<typeof clientAccess>[0]): Record<string, unknown> {
  const a = clientAccess(request);
  return { ip: a.ip, port: a.port, forwardedFor: a.forwardedFor };
}

/** Teto de frequencia: devolve true no maximo 1 vez por `windowMs` por chave. */
export class KeyedThrottle {
  private readonly last = new Map<string, number>();
  constructor(
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}
  allow(key: string): boolean {
    const t = this.now();
    const prev = this.last.get(key);
    if (prev !== undefined && t - prev < this.windowMs) return false;
    if (this.last.size > 20_000) for (const [k, v] of this.last) if (t - v >= this.windowMs) this.last.delete(k);
    this.last.set(key, t);
    return true;
  }
}

/**
 * `trustProxy` por numero de saltos. Confia nos `hops` enderecos mais proximos
 * do servidor (o par do socket e, depois, as entradas do X-Forwarded-For da
 * direita para a esquerda): com hops=1 o IP do cliente e o ULTIMO valor do
 * X-Forwarded-For, o que o ingress anexou — o que o cliente escreveu a esquerda
 * nunca conta. hops=0 desliga (IP do par do socket).
 */
export function trustProxyHops(hops: number): false | ((address: string, hop: number) => boolean) {
  if (hops <= 0) return false;
  return (_address, hop) => hop < hops;
}
