import { signedHeaders } from './sign'
import type { CrmConfig, CrmDeliveryResult, CrmEventResult, FetchLike } from './types'

const TIMEOUT_MS = 15_000

async function readJson(response: Response): Promise<any> {
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    return { error: text.slice(0, 300) }
  }
}

/**
 * Push one batch of events to the CRM. Never throws for an HTTP or transport
 * failure: the caller records the failure on the outbox row and retries.
 */
export async function postEvents(
  config: CrmConfig,
  events: Array<{ eventId: string; type: string; occurredAt?: string; test?: boolean; data: Record<string, unknown> }>,
  options: { fetchImpl?: FetchLike; now?: Date } = {},
): Promise<CrmDeliveryResult> {
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as FetchLike)
  const rawBody = JSON.stringify({ events })
  const headers = signedHeaders({
    secret: config.hmacSecret,
    token: config.serviceToken,
    rawBody,
    now: options.now,
  })

  let response: Response
  try {
    response = await fetchImpl(`${config.baseUrl}/api/integrations/raqeem/events`, {
      method: 'POST',
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (error: any) {
    return {
      ok: false,
      statusCode: null,
      results: [],
      error: `تعذّر الوصول للـCRM: ${String(error?.message || error).slice(0, 300)}`,
    }
  }

  const body = await readJson(response)
  const results: CrmEventResult[] = Array.isArray(body?.results) ? body.results : []
  if (!response.ok) {
    return {
      ok: false,
      statusCode: response.status,
      results,
      error: String(body?.error || `HTTP ${response.status}`).slice(0, 300),
    }
  }
  if (results.length !== events.length) {
    return {
      ok: false,
      statusCode: response.status,
      results,
      error: `ردّ الـCRM بعدد نتائج مختلف (${results.length} من ${events.length})`,
    }
  }
  return { ok: true, statusCode: response.status, results }
}

/** Read the CRM's own record of what it received from us (used by the settings page). */
export async function fetchCrmEvents(
  config: CrmConfig,
  options: { fetchImpl?: FetchLike; limit?: number } = {},
): Promise<{ ok: boolean; statusCode: number | null; error?: string; body?: any }> {
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as FetchLike)
  const limit = Math.min(Math.max(options.limit ?? 10, 1), 100)
  try {
    const response = await fetchImpl(`${config.baseUrl}/api/integrations/raqeem/events?limit=${limit}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${config.serviceToken}`, accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    } as RequestInit)
    const body = await readJson(response)
    if (!response.ok) {
      return { ok: false, statusCode: response.status, error: String(body?.error || `HTTP ${response.status}`).slice(0, 300) }
    }
    return { ok: true, statusCode: response.status, body }
  } catch (error: any) {
    return { ok: false, statusCode: null, error: `تعذّر الوصول للـCRM: ${String(error?.message || error).slice(0, 300)}` }
  }
}

/** Pull customer records from the CRM (customers:read). */
export async function pullCustomers(
  config: CrmConfig,
  query: { search: string; limit?: number },
  options: { fetchImpl?: FetchLike } = {},
): Promise<{ ok: boolean; statusCode: number | null; error?: string; body?: any }> {
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as FetchLike)
  const limit = Math.min(Math.max(query.limit ?? 10, 1), 50)
  const url = `${config.baseUrl}/api/v1/customers?search=${encodeURIComponent(query.search)}&limit=${limit}`
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { authorization: `Bearer ${config.serviceToken}`, accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    } as RequestInit)
    const body = await readJson(response)
    if (!response.ok) {
      return { ok: false, statusCode: response.status, error: String(body?.error || `HTTP ${response.status}`).slice(0, 300) }
    }
    return { ok: true, statusCode: response.status, body }
  } catch (error: any) {
    return { ok: false, statusCode: null, error: `تعذّر الوصول للـCRM: ${String(error?.message || error).slice(0, 300)}` }
  }
}

/** The CRM's own health probe, for the connection state on the settings page. */
export async function fetchCrmHealth(
  baseUrl: string,
  options: { fetchImpl?: FetchLike } = {},
): Promise<{ ok: boolean; body?: any; error?: string }> {
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as FetchLike)
  try {
    const response = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/api/health`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
    } as RequestInit)
    const body = await readJson(response)
    return { ok: response.ok, body }
  } catch (error: any) {
    return { ok: false, error: String(error?.message || error).slice(0, 200) }
  }
}
