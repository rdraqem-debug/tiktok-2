import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyReply } from 'fastify';
import { UnauthorizedError, UpstreamError, ValidationError, type Env } from '@raqeem/shared';
import { Public } from '../authz/public.decorator';
import type { Principal } from '../authz/identity.service';
import { APP_CONFIG } from '../common/tokens';
import { SESSION_COOKIE, issueSession } from './session';

interface LoginBody {
  email?: unknown;
  password?: unknown;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * Demo sign-in. It exists because the live demo has no Keycloak realm of its
 * own; production runs AUTH_MODE=keycloak and this endpoint returns 404.
 */
@Controller('auth')
export class AuthController {
  constructor(@Inject(APP_CONFIG) private readonly config: Env) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: LoginBody, @Res({ passthrough: true }) reply: FastifyReply) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !password) {
      throw new ValidationError('Email and password are required');
    }

    // Keycloak is the identity provider: we ask it for a token and keep that
    // token in an httpOnly cookie. No password is stored or hashed here.
    if (this.config.AUTH_MODE === 'keycloak') {
      const form = new URLSearchParams({
        grant_type: 'password',
        client_id: this.config.KEYCLOAK_CLIENT_ID,
        username: email,
        password,
        scope: 'openid profile email',
      });
      let response: Response;
      try {
        response = await fetch(this.config.KEYCLOAK_TOKEN_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
          signal: AbortSignal.timeout(8000),
        });
      } catch (error) {
        // A dead identity provider is a dependency failure, never bad credentials.
        throw new UpstreamError('The identity provider is unreachable', {
          reason: error instanceof Error ? error.message : 'fetch failed',
        });
      }
      if (!response.ok) {
        const failure = (await response.json().catch(() => null)) as { error?: string } | null;
        // Keycloak answers invalid_grant when the user or the password is wrong.
        if (response.status === 400 && failure?.error === 'invalid_grant') {
          throw new UnauthorizedError('Wrong email or password');
        }
        throw new UpstreamError('The identity provider refused the sign-in', {
          status: response.status,
          error: failure?.error ?? null,
        });
      }
      const tokens = (await response.json()) as { access_token?: string };
      if (!tokens.access_token) throw new UnauthorizedError('The identity provider returned no token');
      const secure = this.config.NODE_ENV === 'production' ? '; Secure' : '';
      void reply.header(
        'set-cookie',
        `${SESSION_COOKIE}=${tokens.access_token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200${secure}`,
      );
      return { signedIn: true, email, provider: 'keycloak' };
    }
    if (!this.config.DEMO_PASSWORD_HASH) {
      throw new UnauthorizedError('Demo sign-in is not configured');
    }
    const expected = Buffer.from(this.config.DEMO_PASSWORD_HASH, 'utf8');
    const provided = Buffer.from(sha256(password), 'utf8');
    const emailOk = email === this.config.DEMO_EMAIL.toLowerCase();
    const passwordOk = expected.length === provided.length && timingSafeEqual(expected, provided);
    if (!emailOk || !passwordOk) {
      throw new UnauthorizedError('Wrong email or password');
    }

    const token = await issueSession(this.config, { sub: `user:${email}`, email });
    // Written by hand so the API does not need a cookie plugin for one header.
    const secure = this.config.NODE_ENV === 'production' ? '; Secure' : '';
    void reply.header(
      'set-cookie',
      `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200${secure}`,
    );
    return { signedIn: true, email };
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Res({ passthrough: true }) reply: FastifyReply) {
    void reply.header('set-cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    return { signedOut: true };
  }

  @Get('me')
  me(@Req() request: { principal: Principal }) {
    return { id: request.principal.id, email: request.principal.email ?? null, source: request.principal.source };
  }
}
