import { describe, expect, it, vi } from 'vitest'
import { createHmac } from 'node:crypto'
import { signBody, signedHeaders } from '../src/sign'
import { postEvents } from '../src/client'
import { drainOutbox } from '../src/drain'
import { backoffMs } from '../src/outbox'
import type { CrmConfig } from '../src/types'

const config: CrmConfig = {
  baseUrl: 'https://crm.example',
  serviceToken: 'mwk_test',
  hmacSecret: 'x'.repeat(64),
  batchSize: 20,
  maxAttempts: 3,
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'row-1',
    eventId: 'evt-1',
    type: 'lead.created',
    payload: { eventId: 'evt-1', type: 'lead.created', occurredAt: '2026-12-18T17:00:00.000Z', data: { phone: '966500000000' } },
    status: 'delivering',
    attempts: 1,
    nextAttemptAt: new Date(),
    lastStatusCode: null,
    lastError: null,
    crmRefType: null,
    crmRefId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deliveredAt: null,
    deadAt: null,
    ...overrides,
  } as any
}

describe('service signature', () => {
  it('signs "<timestamp>.<body>" with HMAC-SHA256 and sends both halves', () => {
    const body = '{"events":[]}'
    const now = new Date('2026-12-18T17:00:00Z')
    const headers = signedHeaders({ secret: 's'.repeat(64), token: 'mwk_t', rawBody: body, now })
    const expected =
      'sha256=' + createHmac('sha256', 's'.repeat(64)).update(`${Math.floor(now.getTime() / 1000)}.${body}`).digest('hex')
    expect(headers['x-raqeem-signature']).toBe(expected)
    expect(headers['x-raqeem-timestamp']).toBe(String(Math.floor(now.getTime() / 1000)))
    expect(headers.authorization).toBe('Bearer mwk_t')
  })

  it('changes the signature when the body changes', () => {
    expect(signBody('k'.repeat(32), '1700000000', '{"a":1}')).not.toBe(signBody('k'.repeat(32), '1700000000', '{"a":2}'))
  })
})

describe('postEvents', () => {
  it('posts the batch and reports the per-event answers', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ results: [{ eventId: 'evt-1', status: 'processed', refType: 'customer', refId: 'c1' }] }), { status: 200 }))
    const result = await postEvents(config, [{ eventId: 'evt-1', type: 'lead.created', data: {} }], { fetchImpl: fetchImpl as any })
    expect(result.ok).toBe(true)
    expect(result.results[0]).toMatchObject({ status: 'processed', refId: 'c1' })
    const [url, init] = (fetchImpl as any).mock.calls[0]
    expect(url).toBe('https://crm.example/api/integrations/raqeem/events')
    expect((init.headers as Record<string, string>)['x-raqeem-signature']).toMatch(/^sha256=[0-9a-f]{64}$/)
  })

  it('treats a refused signature as a failure, not a success', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: 'توقيع الخدمة مرفوض' }), { status: 403 }))
    const result = await postEvents(config, [{ eventId: 'evt-1', type: 'lead.created', data: {} }], { fetchImpl: fetchImpl as any })
    expect(result.ok).toBe(false)
    expect(result.statusCode).toBe(403)
    expect(result.error).toContain('توقيع')
  })

  it('reports a network failure without throwing', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNREFUSED')
    })
    const result = await postEvents(config, [{ eventId: 'evt-1', type: 'lead.created', data: {} }], { fetchImpl: fetchImpl as any })
    expect(result.ok).toBe(false)
    expect(result.statusCode).toBeNull()
    expect(result.error).toContain('ECONNREFUSED')
  })

  it('refuses a reply that does not answer every event', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ results: [] }), { status: 200 }))
    const result = await postEvents(config, [{ eventId: 'evt-1', type: 'lead.created', data: {} }], { fetchImpl: fetchImpl as any })
    expect(result.ok).toBe(false)
  })
})

describe('drainOutbox', () => {
  it('marks the accepted event delivered with the CRM row, and retries the refused one', async () => {
    const delivered: any[] = []
    const failed: any[] = []
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            results: [
              { eventId: 'evt-1', status: 'processed', refType: 'customer', refId: 'cust-9' },
              { eventId: 'evt-2', status: 'failed', error: 'lead.created بلا هاتف أو بريد' },
            ],
          }),
          { status: 200 },
        ),
    )

    const report = await drainOutbox({
      db: {} as any,
      config,
      fetchImpl: fetchImpl as any,
      deps: {
        claimDue: async () => [row(), row({ id: 'row-2', eventId: 'evt-2' })],
        markDelivered: async (_db, rows) => {
          delivered.push(...rows)
        },
        markFailed: async (_db, rows, options) => {
          failed.push(...rows)
          return { failed: rows.filter(r => r.attempts < options.maxAttempts).length, dead: rows.filter(r => r.attempts >= options.maxAttempts).length }
        },
      },
    })

    expect(report.delivered).toBe(1)
    expect(report.failed).toBe(1)
    expect(delivered).toEqual([{ id: 'row-1', refType: 'customer', refId: 'cust-9' }])
    expect(failed[0]).toMatchObject({ id: 'row-2', error: 'lead.created بلا هاتف أو بريد' })
  })

  it('sends one request for the whole batch, not one per event', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ results: [{ eventId: 'evt-1', status: 'processed' }] }), { status: 200 }))
    await drainOutbox({
      db: {} as any,
      config,
      fetchImpl: fetchImpl as any,
      deps: {
        claimDue: async () => [row()],
        markDelivered: async () => {},
        markFailed: async () => ({ failed: 0, dead: 0 }),
      },
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('counts a dead event once the attempts reach the limit', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: 'boom' }), { status: 500 }))
    const report = await drainOutbox({
      db: {} as any,
      config,
      fetchImpl: fetchImpl as any,
      deps: {
        claimDue: async () => [row({ attempts: 3 })],
        markDelivered: async () => {},
        markFailed: async (_db, rows, options) => ({
          failed: rows.filter(r => r.attempts < options.maxAttempts).length,
          dead: rows.filter(r => r.attempts >= options.maxAttempts).length,
        }),
      },
    })
    expect(report.dead).toBe(1)
    expect(report.failed).toBe(0)
  })

  it('does nothing when no row is due', async () => {
    const fetchImpl = vi.fn()
    const report = await drainOutbox({
      db: {} as any,
      config,
      fetchImpl: fetchImpl as any,
      deps: { claimDue: async () => [], markDelivered: async () => {}, markFailed: async () => ({ failed: 0, dead: 0 }) },
    })
    expect(report.claimed).toBe(0)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('backoff', () => {
  it('doubles from one minute and stops at six hours', () => {
    expect(backoffMs(1)).toBe(60_000)
    expect(backoffMs(2)).toBe(120_000)
    expect(backoffMs(3)).toBe(240_000)
    expect(backoffMs(30)).toBe(6 * 3600_000)
  })
})
