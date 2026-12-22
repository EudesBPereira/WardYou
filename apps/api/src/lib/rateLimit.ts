import { AppError } from "./errors.js";

/**
 * Limitador de tentativas em janela fixa, EM MEMORIA.
 *
 * Existe porque a API nao tinha NENHUM rate limit: login, forgot-password,
 * entrada por codigo de convite e cadastro aceitavam tentativas ilimitadas.
 *
 * Limites conhecidos (de proposito, e declarados para ninguem confiar alem do
 * que ele entrega):
 *  - O estado e por PROCESSO. Com N replicas o teto efetivo e N vezes maior, e
 *    um cold start (`min-replicas 0`) zera o contador. Para producao com mais de
 *    uma replica, mover para Redis/banco (ver docs/launch/05-backend-seguranca.md).
 *  - A chave e quem chama decide. As rotas usam IDENTIDADE (e-mail, userId),
 *    NAO o IP: atras do ingress do Container Apps `request.ip` so e confiavel
 *    com `trustProxy` calibrado, e um erro ai colapsaria todos os usuarios num
 *    unico balde (auto-DoS no dia do lancamento).
 */
export class AttemptLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  private prune(): void {
    const t = this.now();
    for (const [k, v] of this.buckets) if (v.resetAt <= t) this.buckets.delete(k);
  }

  /** Tentativas restantes na janela atual (sem consumir). */
  remaining(key: string): number {
    const b = this.buckets.get(key);
    if (!b || b.resetAt <= this.now()) return this.max;
    return Math.max(0, this.max - b.count);
  }

  /** Lanca 429 se a chave ja estourou o teto. Nao consome. */
  assertAllowed(key: string, message = "Muitas tentativas. Aguarde alguns minutos e tente de novo."): void {
    if (this.remaining(key) <= 0) throw new AppError("TooManyRequests", message, 429);
  }

  /** Registra uma tentativa (tipicamente: uma FALHA). Devolve quantas restam. */
  hit(key: string): number {
    if (this.buckets.size > 10_000) this.prune();
    const t = this.now();
    const b = this.buckets.get(key);
    if (!b || b.resetAt <= t) {
      this.buckets.set(key, { count: 1, resetAt: t + this.windowMs });
      return this.max - 1;
    }
    b.count += 1;
    return Math.max(0, this.max - b.count);
  }

  /** Zera a chave (ex.: login bem-sucedido). */
  reset(key: string): void {
    this.buckets.delete(key);
  }
}

// Instancias compartilhadas pelas rotas.
/** Falhas de login por e-mail: 10 a cada 15 min. Zera no sucesso. */
export const loginFailures = new AttemptLimiter(10, 15 * 60_000);
/** Pedidos de redefinicao de senha por e-mail: 3 por hora. */
export const forgotPasswordRequests = new AttemptLimiter(3, 60 * 60_000);
/** Codigos de convite errados por usuario: 10 a cada 15 min (anti brute force). */
export const inviteCodeFailures = new AttemptLimiter(10, 15 * 60_000);
/** Teto GLOBAL de cadastros por processo/hora: so protege o banco de uma inundacao
 *  distribuida (a defesa de verdade e o WAF na borda). Era 600, e 600 cadastros
 *  falsos vindos de UM endereco bloqueavam todo cadastro real por uma hora. O
 *  limite que segura um script agora e por rede de origem (rotas/auth.ts). */
export const registrations = new AttemptLimiter(20_000, 60 * 60_000);

// Antifurto nativo (token escopado, sem o JS do app). Chave = userId.
/** Disparos de SOS pelo servico nativo: 6/min. O dedupe do SOS ja segura a duplicata; isto segura um aparelho em loop. */
export const antifurtoTriggers = new AttemptLimiter(6, 60_000);
/** Pontos de posicao do SOS nativo: 1 a cada 10 s (so cobra apos validar o sosId). */
export const antifurtoLocations = new AttemptLimiter(1, 10_000);
/** Emissoes do token escopado: 10/min por usuario (o app emite 1 por login/renovacao; isto so segura abuso). */
export const antifurtoTokenIssues = new AttemptLimiter(10, 60_000);

// Geofence nativo (token escopado, sem o JS do app). Chave = userId.
/** Emissoes do token escopado do geofence: 10/min por usuario (o app emite 1 por sincronizacao com token vencendo). */
export const geofenceTokenIssues = new AttemptLimiter(10, 60_000);
/** Relatos de posicao por transicao de geofence: 12/min. Uma saida de varias zonas dispara varias transicoes juntas; isto so segura um aparelho em loop. */
export const geofenceReports = new AttemptLimiter(12, 60_000);
