/**
 * The API lists memberships, so someone who shares two families with me comes
 * twice (and so do I). Screens about PEOPLE keep one row each: the one that shows
 * the location, when only one family may see it; otherwise the first.
 */
export function onePerPerson<T extends { id: string; userId: string | null; canViewLocation?: boolean }>(rows: T[]): T[] {
  const byPerson = new Map<string, T>();
  for (const row of rows) {
    const key = row.userId ?? row.id;
    const kept = byPerson.get(key);
    if (!kept || (!kept.canViewLocation && row.canViewLocation)) byPerson.set(key, row);
  }
  return [...byPerson.values()];
}
