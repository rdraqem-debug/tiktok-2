import { SignJWT, jwtVerify } from 'jose';
import type { Env } from '@raqeem/shared';

export const SESSION_COOKIE = 'raqeem_session';

export interface SessionPayload {
  sub: string;
  email: string;
}

function secret(config: Env): Uint8Array {
  return new TextEncoder().encode(config.SESSION_SECRET);
}

export async function issueSession(config: Env, payload: SessionPayload): Promise<string> {
  return new SignJWT({ email: payload.email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(secret(config));
}

export async function verifySession(config: Env, token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret(config));
    if (!payload.sub) return null;
    return { sub: payload.sub, email: String(payload.email ?? '') };
  } catch {
    return null;
  }
}
