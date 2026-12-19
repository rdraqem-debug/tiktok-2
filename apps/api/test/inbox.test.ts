import { describe, expect, it } from 'vitest';
import {
  adIdFromReferral,
  displayPhone,
  extractReferral,
  handleFromPhone,
  maskPhone,
  serviceWindow,
  touchFlags,
} from '../src/inbox/attribution';

describe('whatsapp referral extraction', () => {
  it('reads the referral Meta puts on the first inbound message', () => {
    const message = {
      id: 'wamid.1',
      type: 'text',
      text: { body: 'مرحبا' },
      referral: {
        source_url: 'https://fb.me/abc',
        source_id: '1790000000000001',
        source_type: 'ad',
        headline: 'عرض العمرة',
        ctwa_clid: 'ARAKLqWx',
      },
    };
    const referral = extractReferral(message);
    expect(referral).not.toBeNull();
    expect(referral?.ctwaClid).toBe('ARAKLqWx');
    expect(referral?.sourceId).toBe('1790000000000001');
    expect(referral?.sourceType).toBe('ad');
    expect(referral?.headline).toBe('عرض العمرة');
  });

  it('reads a referral nested under context', () => {
    const referral = extractReferral({ context: { referral: { ctwa_clid: 'clid-2', source_type: 'post' } } });
    expect(referral?.ctwaClid).toBe('clid-2');
  });

  it('treats an ordinary message as no referral at all', () => {
    expect(extractReferral({ id: 'wamid.2', text: { body: 'هاي' } })).toBeNull();
    expect(extractReferral(null)).toBeNull();
  });

  it('refuses a referral with nothing identifying in it', () => {
    expect(extractReferral({ referral: { headline: 'عرض' } })).toBeNull();
  });

  it('only treats an ad referral as an ad id', () => {
    const asAd = extractReferral({ referral: { source_id: '123', source_type: 'ad' } });
    const asPost = extractReferral({ referral: { source_id: '123', source_type: 'post' } });
    expect(asAd && adIdFromReferral(asAd)).toBe('123');
    expect(asPost && adIdFromReferral(asPost)).toBeNull();
  });
});

describe('first touch and last touch', () => {
  it('marks the earliest as first and the newest as last, never rewriting one row', () => {
    const flags = touchFlags([
      { id: 'b', capturedAt: new Date('2026-12-19T10:00:00Z') },
      { id: 'a', capturedAt: new Date('2026-12-18T09:00:00Z') },
      { id: 'c', capturedAt: new Date('2026-12-19T12:00:00Z') },
    ]);
    expect(flags.get('a')).toEqual({ firstTouch: true, lastTouch: false });
    expect(flags.get('b')).toEqual({ firstTouch: false, lastTouch: false });
    expect(flags.get('c')).toEqual({ firstTouch: false, lastTouch: true });
  });

  it('keeps a single click as both the first and the last touch', () => {
    const flags = touchFlags([{ id: 'only', capturedAt: new Date('2026-12-19T10:00:00Z') }]);
    expect(flags.get('only')).toEqual({ firstTouch: true, lastTouch: true });
  });
});

describe('the 24-hour customer-service window', () => {
  const now = new Date('2026-12-19T12:00:00Z');

  it('is open inside 24 hours of the customer’s last message', () => {
    const state = serviceWindow(new Date('2026-12-19T09:00:00Z'), now);
    expect(state.open).toBe(true);
    expect(state.closesAt?.toISOString()).toBe('2026-12-20T09:00:00.000Z');
    expect(state.reason).toBeNull();
  });

  it('is closed at and after 24 hours, with the reason said plainly', () => {
    const state = serviceWindow(new Date('2026-12-18T12:00:00Z'), now);
    expect(state.open).toBe(false);
    expect(state.reason).toContain('القالب المعتمد فقط');
  });

  it('is closed when the customer never wrote', () => {
    const state = serviceWindow(null, now);
    expect(state.open).toBe(false);
    expect(state.reason).toContain('لا توجد نافذة خدمة مفتوحة');
  });
});

describe('phone handling', () => {
  it('compares a WhatsApp handle to a CRM phone by digits only', () => {
    expect(handleFromPhone('+971 50 326 0610')).toBe('971503260610');
    expect(handleFromPhone('971503260610')).toBe('971503260610');
    expect(displayPhone('971503260610')).toBe('+971503260610');
  });

  it('masks a phone down to its last three digits', () => {
    expect(maskPhone('+971503260610')).toBe('*********610');
  });
});
