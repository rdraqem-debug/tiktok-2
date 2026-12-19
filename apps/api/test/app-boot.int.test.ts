import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { InMemoryGrantSource, PermissionEngine } from '@raqeem/shared';
import { AppModule } from '../src/app.module';
import { PERMISSIONS } from '../src/common/tokens';

/**
 * Boots the real Nest module: this catches a broken provider graph, a missing
 * injection token or a bad route decorator, which a service-level test cannot.
 * It needs no database because /health/live never touches one.
 */
describe('api boot', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      // No grants and no database: the guard must still refuse, and the refusal
      // must come out as a 403 rather than an unhandled 500.
      .overrideProvider(PERMISSIONS)
      .useValue(new PermissionEngine(new InMemoryGrantSource([])))
      .compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  }, 60_000);

  afterAll(async () => {
    await app?.close();
  });

  it('answers the liveness probe', async () => {
    const response = await app.inject({ method: 'GET', url: '/health/live' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('refuses a read route without an identity', async () => {
    const response = await app.inject({ method: 'GET', url: '/accounts/acct_1/campaigns' });
    expect(response.statusCode).toBe(401);
  });

  it('refuses a change request from a caller with no grant', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/change-requests',
      headers: { 'x-raqeem-user': 'user:stranger', 'content-type': 'application/json' },
      payload: {
        adAccountId: 'acct_1',
        action: 'campaign.pause',
        targetType: 'campaign',
        targetId: 'c1',
        payload: { operation_status: 'DISABLE' },
        expectedImpact: {},
        reason: 'no grant for this caller',
        source: 'human',
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('forbidden');
  });
});
