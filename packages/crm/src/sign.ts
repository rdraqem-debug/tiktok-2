import { createHmac } from 'node:crypto'

/**
 * The CRM signs nothing for us and we sign nothing for it by accident: every
 * push carries both halves of the service handshake.
 *
 *   authorization: Bearer mwk_...            who we are (a CRM API key with events:write)
 *   x-raqeem-timestamp: <unix seconds>       when it was sent
 *   x-raqeem-signature: sha256=<hex>         HMAC-SHA256(secret, "<ts>.<raw body>")
 *
 * The timestamp is inside the signed string, so the CRM can refuse a captured
 * body replayed later (it allows five minutes of clock skew).
 */

export const SIGNATURE_HEADER = 'x-raqeem-signature'
export const TIMESTAMP_HEADER = 'x-raqeem-timestamp'

export function signBody(secret: string, timestamp: string, rawBody: string): string {
  const digest = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex')
  return `sha256=${digest}`
}

export function signedHeaders(
  input: { secret: string; token: string; rawBody: string; now?: Date },
): Record<string, string> {
  const timestamp = String(Math.floor((input.now ?? new Date()).getTime() / 1000))
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${input.token}`,
    [TIMESTAMP_HEADER]: timestamp,
    [SIGNATURE_HEADER]: signBody(input.secret, timestamp, input.rawBody),
  }
}
