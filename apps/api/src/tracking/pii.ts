import { createHash, randomBytes } from 'node:crypto';

/**
 * Personal data never leaves in the clear.
 *
 * Raw phone and email may be stored in our own database; anything sent to a
 * third party (TikTok's Events API) carries a SHA-256 hash of the normalised
 * value, and an IP address is only ever stored as a hash. No PII in log lines.
 */

export function normaliseEmail(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed) ? trimmed : null;
}

/** Digits with a leading +, the shape Meta and TikTok both accept. */
export function normalisePhone(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/[^0-9]/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return `+${digits}`;
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** A hash of the IP, salted so the same address cannot be recognised across days. */
export function hashIp(ip: string | null | undefined, salt: string): string | null {
  const value = (ip ?? '').trim();
  if (!value) return null;
  return sha256Hex(`${salt}:${value}`);
}

/** A per-process salt, replaced on restart, so stored IP hashes age out naturally. */
export const IP_SALT = process.env.TRACKING_IP_SALT || randomBytes(16).toString('hex');

/** What a forward would carry: hashed identifiers and nothing else. */
export function hashedIdentifiers(input: { email?: string | null; phone?: string | null }): Record<string, string> {
  const out: Record<string, string> = {};
  const email = normaliseEmail(input.email);
  if (email) out.em = sha256Hex(email);
  const phone = normalisePhone(input.phone);
  if (phone) out.ph = sha256Hex(phone.replace(/^\+/, ''));
  return out;
}
