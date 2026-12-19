import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { drainOutbox, loadCrmConfig } from '@raqeem/crm'
import { crmDb, hasDatabase } from '../../settings/crm/store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * The outbox drain. Called by the host cron every minute:
 *
 *   /opt/raqeem-tiktok/scripts/crm-drain.sh
 *
 * Not under /api on purpose: nginx sends /api to the Nest API, and the drain
 * belongs to the web process, which owns the outbox connection.
 */

function tokenMatches(given: string | null): boolean {
  const expected = process.env.CRM_DRAIN_TOKEN || ''
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function POST(request: Request) {
  const header = request.headers.get('x-crm-drain-token')
  const query = new URL(request.url).searchParams.get('token')
  if (!tokenMatches(header || query)) {
    return NextResponse.json({ error: 'غير مصرح' }, { status: 401 })
  }
  if (!hasDatabase()) return NextResponse.json({ error: 'DATABASE_URL غير مضبوط' }, { status: 500 })

  const config = loadCrmConfig()
  if (!config) return NextResponse.json({ error: 'ربط الـCRM غير مضبوط' }, { status: 503 })

  const report = await drainOutbox({ db: crmDb(), config })
  return NextResponse.json({
    claimed: report.claimed,
    delivered: report.delivered,
    failed: report.failed,
    dead: report.dead,
    at: new Date().toISOString(),
  })
}

export async function GET(request: Request) {
  return POST(request)
}
