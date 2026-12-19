import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { InMemoryGrantSource, PermissionEngine } from '@raqeem/shared';
import { createDb, runMigrations, type DbHandle } from '@raqeem/db';
import { SignJWT } from 'jose';
import { AppModule } from '../src/app.module';
import { PERMISSIONS } from '../src/common/tokens';
import { startTestDatabase, type TestDatabase } from './helpers/db';

/**
 * The concurrency proof, over real HTTP.
 *
 * Two requests leave at the same moment for the same single-use code, each on
 * its own booking. One must be redeemed and one must be refused with its reason,
 * and the ledger must hold exactly one row. The API runs on a real socket here,
 * not through an in-process injector, so the race is between two connections.
 */

const ACCOUNT = `acct_${randomUUID().slice(0, 8)}`;
const USER = 'user:coupon-http-test';
const SECRET = 'coupon-http-int-test-secret-value';

let database: TestDatabase;
let handle: DbHandle;
let app: NestFastifyApplication;
let base: string;
let cookie: string;

function grants() {
  return ['coupon.read', 'coupon.write'].map((action) => ({
    id: `grant_${action}`,
    subject: USER,
    adAccount: ACCOUNT,
    action,
    client: 'api',
    effect: 'allow' as const,
  }));
}

beforeAll(async () => {
  database = await startTestDatabase();
  await runMigrations(database.url);

  process.env.NODE_ENV = 'test';
  process.env.AUTH_MODE = 'demo';
  process.env.SESSION_SECRET = SECRET;
  process.env.DATABASE_URL = database.url;
  process.env.LOG_LEVEL = 'silent';

  handle = createDb(database.url, { max: 4 });
  await handle.sql`
    insert into ad_accounts (id, tiktok_advertiser_id, name)
    values (${ACCOUNT}, ${`9${Date.now()}`}, 'Coupon HTTP account')
  `;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PERMISSIONS)
    .useValue(new PermissionEngine(new InMemoryGrantSource(grants())))
    .compile();

  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ trustProxy: true }));
  await app.init();
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = await app.getUrl();

  const token = await new SignJWT({ email: 'demo@raqeem.sa' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(USER)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(SECRET));
  cookie = `raqeem_session=${token}`;
}, 180_000);

afterAll(async () => {
  await app?.close();
  await handle?.close();
  await database?.stop();
});

async function call(method: string, path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* a non-JSON body is kept as text */
  }
  return { status: response.status, body: parsed as Record<string, unknown> };
}

describe('POST /redemptions under a real race', () => {
  it('lets one of two simultaneous redemptions through and refuses the other with its reason', async () => {
    const code = `HTTP${randomUUID().slice(0, 6).toUpperCase()}`;

    const created = await call('POST', `/accounts/${ACCOUNT}/coupons`, {
      code,
      name: 'استخدام واحد عبر HTTP',
      kind: 'percent',
      value: 15,
      maxUses: 1,
      perCustomerLimit: 1,
    });
    expect(created.status).toBe(201);
    const couponId = String((created.body as { id?: string }).id ?? '');
    expect(couponId).not.toBe('');

    const first = await call('POST', `/accounts/${ACCOUNT}/bookings`, {
      reference: `BK-${randomUUID().slice(0, 8)}`,
      customerRef: 'first@example.com',
      market: 'SA',
      subtotal: 1000,
    });
    const second = await call('POST', `/accounts/${ACCOUNT}/bookings`, {
      reference: `BK-${randomUUID().slice(0, 8)}`,
      customerRef: 'second@example.com',
      market: 'SA',
      subtotal: 1000,
    });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    // The race: both requests are in flight before either answer arrives.
    const [a, b] = await Promise.all([
      call('POST', `/accounts/${ACCOUNT}/redemptions`, {
        code,
        bookingId: String((first.body as { id?: string }).id ?? ''),
      }),
      call('POST', `/accounts/${ACCOUNT}/redemptions`, {
        code,
        bookingId: String((second.body as { id?: string }).id ?? ''),
      }),
    ]);

    // Raw evidence, printed so the run's output carries it.
    console.log('--- double fire over HTTP ---');
    console.log('request A ->', a.status, JSON.stringify(a.body));
    console.log('request B ->', b.status, JSON.stringify(b.body));

    const accepted = [a, b].filter((outcome) => outcome.status === 200 || outcome.status === 201);
    const refused = [a, b].filter((outcome) => outcome.status === 409);
    expect(accepted).toHaveLength(1);
    expect(refused).toHaveLength(1);

    const refusal = refused[0]?.body as { error?: { message?: string; details?: { code?: string } } };
    expect(refusal?.error?.details?.code).toBe('exhausted');
    expect(refusal?.error?.message ?? '').toContain(code);

    const ledger = await handle.sql<{ count: string }[]>`
      select count(*)::text as count from coupon_redemptions where coupon_id = ${couponId}
    `;
    console.log('ledger rows for the coupon:', ledger[0]?.count);
    expect(ledger[0]?.count).toBe('1');

    const [counter] = await handle.sql<{ redemptions: number }[]>`
      select redemptions from coupons where id = ${couponId}
    `;
    console.log('counter on the coupon:', counter?.redemptions);
    expect(counter?.redemptions).toBe(1);

    const [eventCount] = await handle.sql<{ count: string }[]>`
      select count(*)::text as count from coupon_events
      where coupon_id = ${couponId} and type = 'redeemed'
    `;
    console.log('redeemed events:', eventCount?.count);
    expect(eventCount?.count).toBe('1');

    const detail = await call('GET', `/accounts/${ACCOUNT}/coupons/${couponId}`);
    expect(detail.status).toBe(200);
    const payload = detail.body as {
      coupon?: { usage?: { redemptions: number; remainingUses: number | null } };
      redemptions?: unknown[];
      events?: unknown[];
    };
    console.log('detail ->', JSON.stringify({ usage: payload.coupon?.usage, redemptions: payload.redemptions?.length, events: payload.events?.length }));
    expect(payload.coupon?.usage?.redemptions).toBe(1);
    expect(payload.coupon?.usage?.remainingUses).toBe(0);
    expect(payload.redemptions).toHaveLength(1);
    expect(payload.events?.length).toBeGreaterThanOrEqual(1);
  }, 60_000);
});
