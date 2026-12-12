import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";

/**
 * Exclusao mutua por chave NO BANCO (advisory lock de transacao do Postgres):
 * duas chamadas com a MESMA chave rodam em serie, mesmo em replicas diferentes.
 *
 * Para tornar atomico um "procura; se nao achar, cria" que nao tem indice unico
 * para protege-lo (o schema e congelado e a API nunca roda migrations). Para
 * "so uma decisao vale" prefira o update condicional (`updateMany` com o estado
 * esperado no where) -- ele nao segura nenhuma trava.
 *
 * REGRA: tudo que `fn` consulta ou grava tem que passar por `tx`. Uma query no
 * `prisma` global abre OUTRA conexao enquanto esta segura a trava; com o pool
 * cheio de chamadas esperando a mesma chave isso trava ate o timeout. Efeitos
 * colaterais (push, realtime, auditoria) fazem-se DEPOIS, com o retorno.
 *
 * A trava solta sozinha no commit/rollback. `hashtextextended` da 64 bits, entao
 * a chance de duas chaves diferentes dividirem a trava (so atrasaria uma a outra)
 * e desprezivel.
 */
export async function withAdvisoryLock<T>(
  key: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
      return fn(tx);
    },
    { maxWait: 10_000, timeout: 15_000 },
  );
}
