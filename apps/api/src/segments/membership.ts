import { createHash } from 'node:crypto';

/**
 * The stamp over a member set. Sorted, so the same people always produce the same
 * hash, and the definition is not part of it: this hash answers "who", the
 * definition hash answers "what filter".
 */
export function membershipHash(contactKeys: string[]): string {
  const sorted = [...new Set(contactKeys.map(String))].sort();
  return createHash('sha256').update(sorted.join('\n')).digest('hex');
}
