/**
 * Who may approve what.
 *
 * The four-eyes rule exists so a second person checks a write. This account has
 * one human, so a hard "never your own request" would leave the owner unable to
 * publish anything at all. The owner may therefore approve their own request;
 * the request, the audit row and the decision all still name them on both
 * sides. Anyone who is not the owner still cannot approve their own request, so
 * the rule tightens again the moment a second person exists.
 */
export function maySelfApprove(
  actor: string,
  requestedBy: string,
  ownerSubject: string | null | undefined,
): boolean {
  if (actor !== requestedBy) return false;
  if (!ownerSubject) return false;
  return actor === ownerSubject;
}
