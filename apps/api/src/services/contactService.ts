import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "../lib/errors.js";
import { sendEmail } from "../lib/mailer.js";

/**
 * Formulario de contato do site institucional (apps/website -> POST /api/v1/contact).
 *
 * Rota PUBLICA, sem autenticacao — por isso as tres defesas abaixo:
 *  - limite de tamanho no schema (e `bodyLimit` na rota);
 *  - honeypot: campo `website` invisivel para gente; robo que preenche recebe 202
 *    como se tivesse dado certo, e nada e enviado (nao ensina o robo a contornar);
 *  - rate limit por IP em memoria. Simples de proposito: com varias replicas cada
 *    uma conta sozinha, o que so afrouxa o limite — aceitavel para um formulario
 *    de contato. Trocar por algo compartilhado se virar alvo.
 *
 * Destinatario: `CONTACT_TO` (lista separada por virgula). Lido direto do
 * process.env para nao mexer no schema de env.ts. Sem destinatario — ou sem ACS
 * configurado (o mailer cai para log) — a mensagem e REGISTRADA no log e a
 * resposta continua 202: o visitante nao tem o que fazer com um erro de infra.
 */

export const CONTACT_TOPICS = ["question", "support", "privacy", "press", "partnership"] as const;

const TOPIC_LABEL: Record<(typeof CONTACT_TOPICS)[number], string> = {
  question: "Duvida",
  support: "Suporte",
  privacy: "Privacidade / LGPD",
  press: "Imprensa",
  partnership: "Parcerias",
};

export const contactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  topic: z.enum(CONTACT_TOPICS),
  message: z.string().trim().min(10).max(5000),
  // Sem consentimento explicito nao tratamos o dado (LGPD art. 7, I).
  consent: z.literal(true),
  // Honeypot: tem que vir vazio. Aceita qualquer string para poder detectar.
  website: z.string().max(500).optional(),
  lang: z.enum(["pt", "en", "es", "fr"]).optional(),
});

export type ContactInput = z.infer<typeof contactSchema>;

// --- rate limit em memoria ------------------------------------------------
const WINDOW_MS = 10 * 60 * 1000; // 10 minutos
const MAX_PER_WINDOW = 5;
const MAX_TRACKED_IPS = 10_000; // teto de memoria: sob flood, esquece os mais antigos
const hits = new Map<string, number[]>();

/** true quando o IP ainda pode enviar; registra a tentativa. Exportado para teste. */
export function takeRateLimitSlot(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.delete(ip); // reinsere no fim: o Map vira uma fila por recencia
  hits.set(ip, recent);
  if (hits.size > MAX_TRACKED_IPS) {
    const oldest = hits.keys().next().value;
    if (oldest !== undefined) hits.delete(oldest);
  }
  return true;
}

/**
 * IP do cliente atras do ingress do Azure Container Apps. O Fastify roda sem
 * `trustProxy`, entao `req.ip` e o do proxy. O ingress ACRESCENTA o IP real ao
 * fim do X-Forwarded-For; o que o cliente forja fica a esquerda. Por isso o
 * ULTIMO item, nao o primeiro.
 */
export function clientIp(forwardedFor: string | string[] | undefined, fallback: string): string {
  const raw = Array.isArray(forwardedFor) ? forwardedFor.join(",") : forwardedFor ?? "";
  const parts = raw.split(",").map((p) => p.trim()).filter(Boolean);
  return parts.at(-1) ?? fallback;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function recipients(): string[] {
  return (process.env.CONTACT_TO ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export type ContactResult = { accepted: true; id: string };

export async function submitContact(input: ContactInput, ip: string): Promise<ContactResult> {
  const id = randomUUID();

  // Honeypot preenchido: finge sucesso, nao envia, nao consome cota de ninguem.
  if (input.website && input.website.trim() !== "") {
    console.warn(`[contact] ${id} honeypot preenchido — descartado`);
    return { accepted: true, id };
  }

  if (!takeRateLimitSlot(ip)) {
    throw new AppError("RateLimited", "Muitas mensagens em pouco tempo. Tente de novo mais tarde.", 429);
  }

  const topic = TOPIC_LABEL[input.topic];
  const subject = `[Site WardYou] ${topic} — ${input.name}`.slice(0, 200);
  const text =
    `Protocolo: ${id}\n` +
    `Assunto: ${topic}\n` +
    `Nome: ${input.name}\n` +
    `E-mail: ${input.email}\n` +
    `Idioma: ${input.lang ?? "pt"}\n` +
    `Consentimento LGPD: sim\n\n` +
    `${input.message}\n`;
  const html =
    `<p><strong>Protocolo:</strong> ${id}<br>` +
    `<strong>Assunto:</strong> ${escapeHtml(topic)}<br>` +
    `<strong>Nome:</strong> ${escapeHtml(input.name)}<br>` +
    `<strong>E-mail:</strong> ${escapeHtml(input.email)}<br>` +
    `<strong>Idioma:</strong> ${escapeHtml(input.lang ?? "pt")}<br>` +
    `<strong>Consentimento LGPD:</strong> sim</p>` +
    `<p style="white-space:pre-wrap">${escapeHtml(input.message)}</p>`;

  // Mesma regra do mailer: o CORPO (nome, e-mail, texto livre = dado pessoal) so
  // vai para o log fora de producao. Em producao, sem entrega, fica so o rastro
  // — e um ERRO alto, porque o visitante recebeu "mensagem recebida".
  const undelivered = (why: string) => {
    if (process.env.NODE_ENV !== "production") {
      console.warn(`[contact] ${why} — mensagem ${id} registrada no log (dev):\n${text}`);
    } else {
      console.error(
        `[contact] ${why} — mensagem ${id} (assunto ${input.topic}, ${input.message.length} caracteres) NAO ENTREGUE. ` +
          `Configure CONTACT_TO e ACS_CONNECTION_STRING/MAIL_FROM.`,
      );
    }
  };

  const to = recipients();
  if (to.length === 0) {
    undelivered("CONTACT_TO nao configurado");
    return { accepted: true, id };
  }

  const results = await Promise.all(to.map((addr) => sendEmail({ to: addr, subject, html, text })));
  if (!results.some(Boolean)) undelivered("envio falhou para todos os destinatarios (ver log do mailer)");
  return { accepted: true, id };
}
