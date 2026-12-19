import { createHmac, timingSafeEqual } from 'node:crypto';

export interface SignatureVerificationInput {
  /** The raw request body exactly as received. Parsing and re-serialising breaks the HMAC. */
  rawBody: string;
  /** The TikTok-Signature header value: `t=<unix seconds>,s=<hex hmac>`. */
  header: string | undefined;
  appSecret: string;
  toleranceSeconds?: number;
  now?: () => number;
}

export interface SignatureVerificationResult {
  valid: boolean;
  reason?: 'missing_header' | 'malformed_header' | 'timestamp_out_of_tolerance' | 'signature_mismatch';
  timestamp?: number;
}

/**
 * TikTok signs inbound webhooks with HMAC-SHA256 over `<timestamp>.<raw body>`
 * using the app's client secret, and sends it in the TikTok-Signature header.
 * Verification is constant-time and rejects stale timestamps so a captured
 * request cannot be replayed later.
 */
export function verifyTikTokSignature(input: SignatureVerificationInput): SignatureVerificationResult {
  const tolerance = input.toleranceSeconds ?? 300;
  const nowSeconds = Math.floor((input.now?.() ?? Date.now()) / 1000);

  if (!input.header) return { valid: false, reason: 'missing_header' };

  const parts = new Map<string, string>();
  for (const segment of input.header.split(',')) {
    const [key, value] = segment.split('=');
    if (key && value) parts.set(key.trim(), value.trim());
  }
  const timestampRaw = parts.get('t');
  const signature = parts.get('s');
  if (!timestampRaw || !signature) return { valid: false, reason: 'malformed_header' };

  const timestamp = Number(timestampRaw);
  if (!Number.isFinite(timestamp)) return { valid: false, reason: 'malformed_header' };
  if (Math.abs(nowSeconds - timestamp) > tolerance) {
    return { valid: false, reason: 'timestamp_out_of_tolerance', timestamp };
  }

  const expected = createHmac('sha256', input.appSecret)
    .update(`${timestamp}.${input.rawBody}`)
    .digest('hex');

  const expectedBuffer = Buffer.from(expected, 'utf8');
  const providedBuffer = Buffer.from(signature, 'utf8');
  if (expectedBuffer.length !== providedBuffer.length) {
    return { valid: false, reason: 'signature_mismatch', timestamp };
  }
  if (!timingSafeEqual(expectedBuffer, providedBuffer)) {
    return { valid: false, reason: 'signature_mismatch', timestamp };
  }
  return { valid: true, timestamp };
}

/** Helper for tests and for the fixture generator: produce the header TikTok would send. */
export function signTikTokPayload(rawBody: string, appSecret: string, timestampSeconds: number): string {
  const signature = createHmac('sha256', appSecret)
    .update(`${timestampSeconds}.${rawBody}`)
    .digest('hex');
  return `t=${timestampSeconds},s=${signature}`;
}
