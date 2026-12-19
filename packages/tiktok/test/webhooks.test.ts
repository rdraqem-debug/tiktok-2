import { describe, expect, it } from 'vitest';
import { signTikTokPayload, verifyTikTokSignature } from '../src';

const SIGNING_KEY = 'test-only-signing-key';
const BODY = JSON.stringify({ event_id: 'evt_1', type: 'campaign.status', data: { campaign_id: 'c1' } });
const NOW = 1_767_000_000_000;

describe('TikTok webhook signature', () => {
  it('accepts a signature produced from the raw body and timestamp', () => {
    const timestamp = Math.floor(NOW / 1000);
    const header = signTikTokPayload(BODY, SIGNING_KEY, timestamp);
    const result = verifyTikTokSignature({ rawBody: BODY, header, appSecret: SIGNING_KEY, now: () => NOW });
    expect(result.valid).toBe(true);
  });

  it('rejects a body that was modified after signing', () => {
    const timestamp = Math.floor(NOW / 1000);
    const header = signTikTokPayload(BODY, SIGNING_KEY, timestamp);
    const tampered = BODY.replace('c1', 'c2');
    const result = verifyTikTokSignature({ rawBody: tampered, header, appSecret: SIGNING_KEY, now: () => NOW });
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('signature_mismatch');
  });

  it('rejects the wrong app secret', () => {
    const timestamp = Math.floor(NOW / 1000);
    const header = signTikTokPayload(BODY, 'another-secret', timestamp);
    const result = verifyTikTokSignature({ rawBody: BODY, header, appSecret: SIGNING_KEY, now: () => NOW });
    expect(result.valid).toBe(false);
  });

  it('rejects a stale timestamp so a captured request cannot be replayed', () => {
    const timestamp = Math.floor(NOW / 1000) - 3600;
    const header = signTikTokPayload(BODY, SIGNING_KEY, timestamp);
    const result = verifyTikTokSignature({ rawBody: BODY, header, appSecret: SIGNING_KEY, now: () => NOW });
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('timestamp_out_of_tolerance');
  });

  it('rejects a missing or malformed header instead of throwing', () => {
    expect(verifyTikTokSignature({ rawBody: BODY, header: undefined, appSecret: SIGNING_KEY }).reason).toBe(
      'missing_header',
    );
    expect(verifyTikTokSignature({ rawBody: BODY, header: 'garbage', appSecret: SIGNING_KEY }).reason).toBe(
      'malformed_header',
    );
  });
});
