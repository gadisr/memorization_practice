/**
 * After a miss, put the same prompt back after two other items, at most once in the set.
 */

export interface ReinsertResult<T> {
  pieces: T[];
  reinserted: Set<string>;
}

export function reinsertMissedPrompt<T>(
  pieces: readonly T[],
  currentIndex: number,
  alreadyReinserted: ReadonlySet<string>,
  keyOf: (piece: T) => string
): ReinsertResult<T> {
  const current = pieces[currentIndex];
  const reinserted = new Set(alreadyReinserted);
  if (current === undefined) return { pieces: [...pieces], reinserted };
  const key = keyOf(current);
  const insertAt = currentIndex + 3;
  if (reinserted.has(key) || insertAt > pieces.length) {
    return { pieces: [...pieces], reinserted };
  }
  const next = [...pieces];
  next.splice(insertAt, 0, current);
  reinserted.add(key);
  return { pieces: next, reinserted };
}
