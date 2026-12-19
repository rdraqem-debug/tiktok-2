/**
 * The rules the public tracking endpoint is held to, kept pure so they can be
 * read and tested without a database.
 *
 * They answer three questions: is this caller over its rate, may this origin
 * post, and what did we manage to match from our own records.
 */

/** A fixed window per key: the first hit opens the window, and the count resets after it. */
export class RateWindow {
  private readonly hits = new Map<string, { count: number; since: number }>();

  constructor(
    private readonly windowMs: number,
    private readonly max: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** True when this hit is over the limit and should be refused. */
  hit(key: string): boolean {
    const now = this.now();
    const entry = this.hits.get(key);
    if (!entry || now - entry.since > this.windowMs) {
      this.hits.set(key, { count: 1, since: now });
      return false;
    }
    entry.count += 1;
    return entry.count > this.max;
  }
}

/**
 * A site with no origins listed accepts any origin (the key alone gates it).
 * A site with origins accepts only those, exactly: a missing origin header is
 * refused, because "no origin" is not "our origin".
 */
export function originAllowed(allowedOrigins: string[], origin: string | null): boolean {
  if (allowedOrigins.length === 0) return true;
  if (!origin) return false;
  return allowedOrigins.includes(origin);
}

export interface MatchCandidate {
  contactKey: string | null;
  customerId: string | null;
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
}

export interface MatchInput {
  ctwaClid?: string;
  /** Already normalised to digits with a leading +, or null. */
  phone: string | null;
  ttclid?: string;
  campaignId?: string;
  adGroupId?: string;
  adId?: string;
}

export interface MatchResult {
  contactKey: string | null;
  customerId: string | null;
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
  note: string | null;
}

/**
 * Precedence: a click id is the exact click and wins; then the phone; then
 * whatever campaign the caller named. A phone we know with no attribution row
 * is reported as exactly that - known contact, no campaign - rather than as a
 * match, so the screen can say which half is missing.
 */
export function decideMatch(
  input: MatchInput,
  found: { byCtwa: MatchCandidate | null; byPhone: MatchCandidate | null },
): MatchResult {
  const named = {
    campaignId: input.campaignId ?? null,
    adGroupId: input.adGroupId ?? null,
    adId: input.adId ?? null,
  };

  if (input.ctwaClid && found.byCtwa) {
    return {
      contactKey: found.byCtwa.contactKey,
      customerId: found.byCtwa.customerId,
      campaignId: found.byCtwa.campaignId ?? named.campaignId,
      adGroupId: found.byCtwa.adGroupId ?? named.adGroupId,
      adId: found.byCtwa.adId ?? named.adId,
      note: 'matched_by_ctwa_clid',
    };
  }

  if (input.phone) {
    const digits = input.phone.replace(/^\+/, '');
    if (found.byPhone) {
      return {
        contactKey: digits,
        customerId: found.byPhone.customerId,
        campaignId: found.byPhone.campaignId ?? named.campaignId,
        adGroupId: found.byPhone.adGroupId ?? named.adGroupId,
        adId: found.byPhone.adId ?? named.adId,
        note: 'matched_by_phone',
      };
    }
    return { contactKey: digits, customerId: null, ...named, note: 'contact_known_but_no_attribution' };
  }

  if (input.ttclid) return { contactKey: null, customerId: null, ...named, note: 'ttclid_not_resolvable_here' };
  if (input.campaignId || input.adId) {
    return { contactKey: null, customerId: null, ...named, note: 'named_by_caller_only' };
  }
  return { contactKey: null, customerId: null, ...named, note: 'unmatched' };
}
