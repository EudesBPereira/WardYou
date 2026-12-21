/** Pairs each incoming medication with the stored row it edits (null = new). By
 *  id when the app sends one, else by name + dosage, else by name alone. Each
 *  stored row is used at most once. */
export function matchMedications<I extends { id?: string; name: string; dosage?: string }>(
  stored: { Id: string; Name: string; Dosage: string | null }[],
  incoming: I[],
): { id: string | null; input: I }[] {
  const free = new Map(stored.map((s) => [s.Id, s]));
  const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
  const out = incoming.map((input) => ({ id: null as string | null, input }));
  const pass = (find: (input: I) => string | undefined) => {
    for (const row of out) {
      if (row.id) continue;
      const id = find(row.input);
      if (id && free.delete(id)) row.id = id;
    }
  };
  pass((i) => (i.id && free.has(i.id) ? i.id : undefined));
  // An explicit id that no longer exists is a new row, not a guess by name.
  const byName = (i: I, same: (s: { Name: string; Dosage: string | null }) => boolean) =>
    i.id ? undefined : [...free.values()].find(same)?.Id;
  pass((i) => byName(i, (s) => norm(s.Name) === norm(i.name) && norm(s.Dosage) === norm(i.dosage)));
  pass((i) => byName(i, (s) => norm(s.Name) === norm(i.name)));
  return out;
}
