import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { drainOutbox, enqueueEvent, isCrmEventType, loadCrmConfig } from '@raqeem/crm'
import { crmDb, hasDatabase } from '../../settings/crm/store'
import { recordIntakeAttribution } from '@/lib/inbox-attribution'
import { activeAccount } from '@/lib/api';

/**
 * Shared intake logic for /crm/lead and /crm/events.
 *
 *   POST /crm/lead      { name, phone, email?, city?, campaign? }  -> lead.created
 *   POST /crm/events    { type, data, occurredAt? }                -> any of the five types
 *
 * The event is written to the outbox and sent at once, so the caller gets the
 * real answer from the CRM (processed / duplicate / failed with its reason)
 * instead of a "queued" that may never happen. If the send fails the row stays
 * in the outbox and the cron retries it; the request still succeeded in
 * recording the event, which is what matters for a lead.
 *
 * Auth: x-crm-intake-token (or ?token=) must equal CRM_INTAKE_TOKEN.
 */

function tokenMatches(given: string | null): boolean {
  const expected = process.env.CRM_INTAKE_TOKEN || ''
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function handleIntake(request: Request): Promise<Response> {
  const header = request.headers.get('x-crm-intake-token')
  const query = new URL(request.url).searchParams.get('token')
  if (!tokenMatches(header || query)) {
    return NextResponse.json({ error: 'غير مصرح' }, { status: 401 })
  }
  if (!hasDatabase()) return NextResponse.json({ error: 'DATABASE_URL غير مضبوط' }, { status: 500 })

  const config = loadCrmConfig()
  if (!config) return NextResponse.json({ error: 'ربط الـCRM غير مضبوط' }, { status: 503 })

  let body: any
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'JSON غير صالح' }, { status: 400 })
  }

  const isLeadPath = new URL(request.url).pathname.endsWith('/lead')
  const type = isLeadPath ? 'lead.created' : String(body?.type || '')
  if (!isCrmEventType(type)) {
    return NextResponse.json({ error: `نوع غير مدعوم: ${type || '(فارغ)'}` }, { status: 400 })
  }

  const db = crmDb()
  // A lead that already knows its ad keeps that knowledge: the inbox reads it
  // from its own attribution events. Absent fields change nothing.
  const attributionId = await recordIntakeAttribution(db, {
    phone: String((body as Record<string, unknown>)?.phone ?? ''),
    adAccountId: String((body as Record<string, unknown>)?.adAccountId ?? (await activeAccount()).id),
    campaignId: (body as Record<string, unknown>)?.campaignId as string | undefined,
    adGroupId: (body as Record<string, unknown>)?.adGroupId as string | undefined,
    adId: (body as Record<string, unknown>)?.adId as string | undefined,
    campaign: (body as Record<string, unknown>)?.campaign as string | undefined,
    raw: (body as Record<string, unknown>) ?? null,
  }).catch(() => null)

  const { eventId } = await enqueueEvent(db, {
    type,
    data: (isLeadPath ? body : body?.data || {}) as Record<string, unknown>,
    occurredAt: body?.occurredAt ? new Date(body.occurredAt) : undefined,
    test: body?.test === true,
  })

  const report = await drainOutbox({ db, config, limit: 5 })
  const row = report.rows.find(r => r.eventId === eventId)

  return NextResponse.json(
    {
      eventId,
      attributionId,
      status: row?.status || 'pending',
      refType: row?.refType ?? null,
      refId: row?.refId ?? null,
      error: row?.error ?? null,
      note:
        row?.status === 'processed' || row?.status === 'duplicate'
          ? 'وصل الـCRM'
          : 'محفوظ في الطابور؛ سيعاد إرساله تلقائياً',
    },
    { status: 202 },
  )
}
