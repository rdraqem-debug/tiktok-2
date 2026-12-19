import { Inject, Injectable } from '@nestjs/common';
import { UnauthorizedError, type Env } from '@raqeem/shared';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { APP_CONFIG } from '../common/tokens';
import { SESSION_COOKIE, verifySession } from '../auth/session';

export interface Principal {
  id: string;
  email?: string;
  roles: string[];
  source: 'keycloak' | 'dev-header';
}

interface IncomingRequest {
  headers: Record<string, string | string[] | undefined>;
}

/**
 * Keycloak is the identity provider. In production only a verified bearer token
 * is accepted; in development a plain header is allowed so the stack can be run
 * without a Keycloak round trip.
 */
@Injectable()
export class IdentityService {
  private jwks?: ReturnType<typeof createRemoteJWKSet>;

  constructor(@Inject(APP_CONFIG) private readonly config: Env) {}

  async resolve(request: IncomingRequest): Promise<Principal> {
    if (this.config.AUTH_MODE === 'demo') {
      return this.fromSession(request);
    }

    const authorization = request.headers['authorization'];
    const header = Array.isArray(authorization) ? authorization[0] : authorization;

    if (header?.startsWith('Bearer ')) {
      return this.fromKeycloak(header.slice('Bearer '.length).trim());
    }

    // The web app keeps the Keycloak access token in an httpOnly cookie and
    // forwards it on server-side calls; a direct API client can send a bearer.
    const cookieToken = this.cookieValue(request, SESSION_COOKIE);
    if (cookieToken) {
      return this.fromKeycloak(cookieToken);
    }

    const devUser = request.headers['x-raqeem-user'];
    const devValue = Array.isArray(devUser) ? devUser[0] : devUser;
    if (this.config.NODE_ENV !== 'production' && devValue) {
      return { id: devValue, roles: ['dev'], source: 'dev-header' };
    }

    throw new UnauthorizedError('A bearer token is required');
  }

  private cookieValue(request: IncomingRequest, name: string): string | undefined {
    const raw = request.headers['cookie'];
    const header = Array.isArray(raw) ? raw[0] : raw;
    for (const part of (header ?? '').split(';')) {
      const [key, ...rest] = part.split('=');
      if (key && key.trim() === name && rest.length > 0) return rest.join('=').trim();
    }
    return undefined;
  }

  private async fromSession(request: IncomingRequest): Promise<Principal> {
    const token = this.cookieValue(request, SESSION_COOKIE);
    if (!token) throw new UnauthorizedError('Sign in first');
    const session = await verifySession(this.config, token);
    if (!session) throw new UnauthorizedError('Session expired');
    return { id: session.sub, email: session.email, roles: ['demo'], source: 'keycloak' };
  }

  private async fromKeycloak(token: string): Promise<Principal> {
    if (!this.jwks) {
      const jwksUrl =
        this.config.KEYCLOAK_JWKS_URL ?? `${this.config.KEYCLOAK_ISSUER}/protocol/openid-connect/certs`;
      this.jwks = createRemoteJWKSet(new URL(jwksUrl));
    }
    let payload: JWTPayload;
    try {
      const verified = await jwtVerify(token, this.jwks, {
        issuer: this.config.KEYCLOAK_ISSUER,
        audience: this.config.KEYCLOAK_AUDIENCE,
      });
      payload = verified.payload;
    } catch {
      throw new UnauthorizedError('Invalid or expired token');
    }
    const roles = Array.isArray(payload.roles) ? (payload.roles as string[]) : [];
    // Permissions are keyed on the person, so the principal is the email when the
    // identity provider gives us one, and the subject when it does not.
    const id =
      typeof payload.email === 'string' && payload.email.length > 0
        ? `user:${payload.email}`
        : `user:${String(payload.sub)}`;
    return {
      id,
      ...(typeof payload.email === 'string' ? { email: payload.email } : {}),
      roles,
      source: 'keycloak',
    };
  }
}
