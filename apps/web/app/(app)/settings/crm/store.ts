import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { createDb, type Database, type DbHandle } from '@raqeem/db'

/**
 * One Postgres pool for the web process, reused across hot reloads. The CRM
 * connector reads and writes its own outbox table (crm_events) directly: the
 * queue must survive a restart of either side, so it cannot live in memory.
 */
const globalForCrm = globalThis as unknown as { crmDb?: DbHandle }

export function crmDb(): Database {
  if (!globalForCrm.crmDb) {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error('DATABASE_URL غير مضبوط في خدمة الويب')
    globalForCrm.crmDb = createDb(url, { max: 4 })
  }
  return globalForCrm.crmDb.db
}

export function hasDatabase(): boolean {
  return !!process.env.DATABASE_URL
}

const INTERNAL = process.env.API_INTERNAL_URL ?? 'http://localhost:3000'

/**
 * Is this session real? Ask the API, which is the only thing that knows how to
 * verify the token the login issued (the cookie is the identity provider's own
 * JWT, not something this app signs).
 *
 * This page reads customer data straight from the database with the service
 * token, so it cannot lean on the API answering 401 for it the way the other
 * screens do: without this check a made-up cookie would render CRM data.
 * Fails closed: if the API cannot answer, the page does not render.
 */
export async function sessionIsValid(cookieHeader: string | undefined): Promise<boolean> {
  if (!cookieHeader) return false
  try {
    const response = await fetch(`${INTERNAL}/auth/me`, {
      headers: { cookie: cookieHeader, accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
    return response.ok
  } catch {
    return false
  }
}

/** Send anyone without a real session back to the sign-in page. */
export async function requireSession(): Promise<void> {
  const jar = await cookies()
  const valid = await sessionIsValid(jar.toString())
  if (!valid) redirect('/login')
}
