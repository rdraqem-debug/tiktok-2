import type { Logger } from '@raqeem/shared';

export type Platform = 'tiktok' | 'meta' | 'google' | 'snap' | 'mock';

export interface VerifyResult {
  ok: boolean;
  probe: string;
  httpStatus?: number | null;
  code?: string | null;
  messageAr?: string | null;
  details?: Record<string, unknown>;
  capabilityRead?: boolean;
  capabilityWrite?: boolean;
  externalAccountId?: string | null;
}

export interface MetricRow {
  date: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
}

export interface PreparedAudience {
  identifiers: string[];
  payloadSha256: string;
}

export interface PushResult {
  ok: boolean;
  audienceId?: string | null;
  code?: string | null;
  messageAr?: string | null;
}

/**
 * One interface, four methods, and adapters that are honest about what they can
 * do. Meta, Google and Snap return platform_not_supported_yet from the same
 * interface rather than pretending, and mock proves the flow without a key.
 */
export interface PlatformAdapter {
  platform: Platform;
  verify(): Promise<VerifyResult>;
  pullMetrics(from: string, to: string): Promise<{ ok: boolean; rows: MetricRow[]; code?: string | null; messageAr?: string | null }>;
  prepareAudience(segmentId: string): Promise<{ ok: boolean; prepared?: PreparedAudience; code?: string | null; messageAr?: string | null }>;
  pushAudience(exportId: string): Promise<PushResult>;
}

const NOT_YET = 'ربط هذه المنصة لسه مش مدعوم في النسخة دي. الحساب مش هيتقري ولا هيتبعت له حاجة.';

/** A platform whose client does not exist yet: every method refuses in words. */
export class UnsupportedAdapter implements PlatformAdapter {
  constructor(public readonly platform: Platform) {}
  async verify(): Promise<VerifyResult> {
    return { ok: false, probe: 'none', code: 'platform_not_supported_yet', messageAr: NOT_YET };
  }
  async pullMetrics() {
    return { ok: false, rows: [], code: 'platform_not_supported_yet', messageAr: NOT_YET };
  }
  async prepareAudience() {
    return { ok: false, code: 'platform_not_supported_yet', messageAr: NOT_YET };
  }
  async pushAudience(): Promise<PushResult> {
    return { ok: false, code: 'platform_not_supported_yet', messageAr: NOT_YET };
  }
}

/** Proves the whole flow with no key: the acceptance list runs on this one. */
export class MockAdapter implements PlatformAdapter {
  readonly platform = 'mock' as const;
  constructor(private readonly logger: Logger) {}
  async verify(): Promise<VerifyResult> {
    this.logger.info({ platform: 'mock' }, 'mock connection verified');
    return { ok: true, probe: 'mock', httpStatus: 200, capabilityRead: true, capabilityWrite: true, externalAccountId: 'mock-account' };
  }
  async pullMetrics(from: string, to: string) {
    const rows: MetricRow[] = [];
    const start = new Date(`${from}T00:00:00Z`).getTime();
    const end = new Date(`${to}T00:00:00Z`).getTime();
    for (let t = start; t <= end; t += 86400000) {
      rows.push({
        date: new Date(t).toISOString().slice(0, 10),
        spend: 120 + (t % 7) * 10,
        impressions: 4200 + (t % 5) * 300,
        clicks: 90 + (t % 3) * 7,
        conversions: 3 + (t % 4),
      });
    }
    return { ok: true, rows };
  }
  async prepareAudience(segmentId: string) {
    return { ok: true, prepared: { identifiers: [], payloadSha256: `mock:${segmentId}` } };
  }
  async pushAudience(): Promise<PushResult> {
    return { ok: true, audienceId: `mock-aud-${Date.now().toString(36)}` };
  }
}

export function adapterFor(platform: Platform, logger: Logger): PlatformAdapter {
  if (platform === 'mock') return new MockAdapter(logger);
  return new UnsupportedAdapter(platform);
}
