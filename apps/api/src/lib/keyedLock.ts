/**
 * Exclusao mutua por chave, em memoria: duas chamadas com a MESMA chave rodam
 * em serie; chaves diferentes nao se bloqueiam.
 *
 * Uso: tornar atomico um "procura; se nao achar, cria" que nao tem indice
 * unico para protege-lo (o schema e congelado e nao ha migrations). Vale
 * dentro de UM processo -- com mais de uma replica a corrida entre replicas
 * continua possivel e so um indice unico parcial no banco a fecha de vez.
 */
const tails = new Map<string, Promise<unknown>>();

export async function withKeyedLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = tails.get(key) ?? Promise.resolve();
  // A cauda nunca rejeita: a falha de uma chamada nao pode envenenar a fila.
  const run = previous.then(fn, fn);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  tails.set(key, tail);
  try {
    return await run;
  } finally {
    if (tails.get(key) === tail) tails.delete(key);
  }
}
