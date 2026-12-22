import { Prisma, type location_events } from "@prisma/client";
import { prisma } from "../db.js";

/**
 * Ultima posicao por usuario (ou por aparelho), resolvida NO BANCO.
 *
 * O `distinct` do Prisma 6 nao vira DISTINCT no SQL: ele traz TODAS as linhas
 * que casam e descarta as repetidas no Node (conferido no QA em 2026-12-21:
 * 3 posicoes pedidas, 1.943 linhas lidas). O mapa da familia faz isso a cada
 * 20 s por app aberto, e o custo crescia com o historico de cada membro. A
 * opcao `nativeDistinct` nao mudou o SQL nesta versao, daí o SQL direto.
 *
 * Para producao, o indice `(UserId, CapturedAt DESC)` torna isto uma leitura
 * de indice por membro (hoje so existe `(UserId, ReceivedAt)`).
 */
const KEYS = new Set(["UserId", "DeviceId"]);
const ORDERS = new Set(["CapturedAt", "ReceivedAt"]);

export interface LatestLocationQuery {
  by: "UserId" | "DeviceId";
  ids: string[];
  /** Mais recente por quando o telefone mediu (CapturedAt) ou por quando chegou (ReceivedAt). */
  newestBy: "CapturedAt" | "ReceivedAt";
  travelGroupId?: string;
  sourceType?: number;
}

export async function latestLocationEvents(q: LatestLocationQuery): Promise<location_events[]> {
  if (q.ids.length === 0) return [];
  // Nomes de coluna nao podem ser parametro: so os da lista fixa.
  if (!KEYS.has(q.by) || !ORDERS.has(q.newestBy)) throw new Error("latestLocationEvents: coluna invalida");
  const by = Prisma.raw(`"${q.by}"`);
  const newest = Prisma.raw(`"${q.newestBy}"`);
  const trip = q.travelGroupId ? Prisma.sql`AND "TravelGroupId" = ${q.travelGroupId}::uuid` : Prisma.empty;
  const source = q.sourceType != null ? Prisma.sql`AND "SourceType" = ${q.sourceType}` : Prisma.empty;
  return prisma.$queryRaw<location_events[]>`
    SELECT DISTINCT ON (${by}) *
    FROM location_events
    WHERE ${by} = ANY(${q.ids}::uuid[]) ${trip} ${source}
    ORDER BY ${by}, ${newest} DESC`;
}
