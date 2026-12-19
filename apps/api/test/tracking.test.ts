import { describe, expect, it } from 'vitest';
import { hashIp, hashedIdentifiers, normaliseEmail, normalisePhone, sha256Hex } from '../src/tracking/pii';
import { RateWindow, decideMatch, originAllowed } from '../src/tracking/rules';

describe('what leaves the building', () => {
  it('normalises a phone to digits with a leading plus', () => {
    expect(normalisePhone('+971 50 326 0610')).toBe('+971503260610');
    expect(normalisePhone('00966500009999')).toBe('+00966500009999');
    expect(normalisePhone('12')).toBeNull();
    expect(normalisePhone('')).toBeNull();
  });

  it('normalises an email to lower case and refuses what is not an address', () => {
    expect(normaliseEmail('  Sara@Example.COM ')).toBe('sara@example.com');
    expect(normaliseEmail('not-an-email')).toBeNull();
  });

  it('forwards hashes only, never the raw value', () => {
    const out = hashedIdentifiers({ email: 'Sara@Example.com', phone: '+971503260610' });
    expect(out.em).toBe(sha256Hex('sara@example.com'));
    expect(out.ph).toBe(sha256Hex('971503260610'));
    expect(Object.values(out).join(' ')).not.toContain('sara');
    expect(Object.values(out).join(' ')).not.toContain('971503260610');
  });

  it('hashes an IP with the salt, so the same address does not read the same twice', () => {
    expect(hashIp('1.2.3.4', 'a')).toBe(sha256Hex('a:1.2.3.4'));
    expect(hashIp('1.2.3.4', 'a')).not.toBe(hashIp('1.2.3.4', 'b'));
    expect(hashIp(null, 'a')).toBeNull();
  });
});

describe('the public endpoint as hostile input', () => {
  it('refuses a caller over its rate and lets it back in on a fresh window', () => {
    let now = 1_000;
    const window = new RateWindow(60_000, 2, () => now);
    expect(window.hit('tk_a')).toBe(false);
    expect(window.hit('tk_a')).toBe(false);
    expect(window.hit('tk_a')).toBe(true);
    // another key has its own budget
    expect(window.hit('tk_b')).toBe(false);
    now += 60_001;
    expect(window.hit('tk_a')).toBe(false);
  });

  it('accepts only a listed origin, and refuses a missing one', () => {
    const allowed = ['https://rdraqeem.com'];
    expect(originAllowed(allowed, 'https://rdraqeem.com')).toBe(true);
    expect(originAllowed(allowed, 'https://evil.example')).toBe(false);
    expect(originAllowed(allowed, null)).toBe(false);
    expect(originAllowed([], 'https://anything.example')).toBe(true);
  });
});

describe('matching an event to what we already know', () => {
  const row = {
    contactKey: '971503260610',
    customerId: 'cust_1',
    campaignId: 'camp_1',
    adGroupId: 'camp_1_g1',
    adId: 'camp_1_g1_a1',
  };

  it('prefers the click id over the phone', () => {
    const match = decideMatch(
      { ctwaClid: 'CLID-1', phone: '+971503260610' },
      { byCtwa: row, byPhone: { ...row, campaignId: 'camp_2' } },
    );
    expect(match.note).toBe('matched_by_ctwa_clid');
    expect(match.campaignId).toBe('camp_1');
    expect(match.contactKey).toBe('971503260610');
  });

  it('falls back to the phone when the click id resolves to nothing', () => {
    const match = decideMatch({ ctwaClid: 'CLID-unknown', phone: '+971503260610' }, { byCtwa: null, byPhone: row });
    expect(match.note).toBe('matched_by_phone');
    expect(match.campaignId).toBe('camp_1');
  });

  it('says a known phone has no attribution instead of calling it a match', () => {
    const match = decideMatch({ phone: '+971503260610' }, { byCtwa: null, byPhone: null });
    expect(match.note).toBe('contact_known_but_no_attribution');
    expect(match.contactKey).toBe('971503260610');
    expect(match.campaignId).toBeNull();
  });

  it('keeps a campaign the caller named, and marks it as named not matched', () => {
    const match = decideMatch({ phone: null, campaignId: 'camp_9' }, { byCtwa: null, byPhone: null });
    expect(match.note).toBe('named_by_caller_only');
    expect(match.campaignId).toBe('camp_9');
    expect(match.contactKey).toBeNull();
  });

  it('says plainly when nothing matched', () => {
    const match = decideMatch({ phone: null }, { byCtwa: null, byPhone: null });
    expect(match.note).toBe('unmatched');
    expect(match.campaignId).toBeNull();
  });

  it('does not pretend a ttclid can be resolved from our own records', () => {
    expect(decideMatch({ phone: null, ttclid: 'tt_1' }, { byCtwa: null, byPhone: null }).note).toBe(
      'ttclid_not_resolvable_here',
    );
  });
});
