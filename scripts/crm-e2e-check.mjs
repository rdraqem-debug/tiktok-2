#!/usr/bin/env node
/**
 * End-to-end check of the CRM service handshake, run from the server:
 *
 *   node scripts/crm-e2e-check.mjs            # one signed lead.created, then the checks
 *   node scripts/crm-e2e-check.mjs --no-send  # only the refusal checks
 *
 * It reads CRM_BASE_URL, CRM_SERVICE_TOKEN and CRM_HMAC_SECRET from deploy/.env
 * and never prints them. Each step prints what the CRM answered, so a failure
 * says which half broke: the key, the signature, or the event itself.
 */
import { createHmac, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const envPath = resolve(here, '..', 'deploy', '.env')
const env = Object.fromEntries(
  readFileSync(envPath, 'utf8')
    .split('\n')
    .filter(line => /^[A-Z_0-9]+=/.test(line))
    .map(line => {
      const at = line.indexOf('=')
      return [line.slice(0, at), line.slice(at + 1)]
    }),
)

const base = (env.CRM_BASE_URL || 'https://crm.rdraqeem.com').replace(/\/+$/, '')
const token = env.CRM_SERVICE_TOKEN
const secret = env.CRM_HMAC_SECRET
if (!token || !secret) {
  console.error('CRM_SERVICE_TOKEN أو CRM_HMAC_SECRET غير موجود في deploy/.env')
  process.exit(1)
}

function signedHeaders(rawBody, now = new Date()) {
  const timestamp = String(Math.floor(now.getTime() / 1000))
  const signature = 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex')
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${token}`,
    'x-raqeem-timestamp': timestamp,
    'x-raqeem-signature': signature,
  }
}

const url = `${base}/api/integrations/raqeem/events`
let failures = 0
function report(name, expected, got, extra = '') {
  const ok = expected === got
  if (!ok) failures += 1
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (توقّعنا ${expected}، جاء ${got})${extra ? ' — ' + extra : ''}`)
}

async function send(body, headers) {
  const response = await fetch(url, { method: 'POST', headers, body })
  let json = null
  try {
    json = await response.json()
  } catch {
    json = null
  }
  return { status: response.status, json }
}

// 1. No key at all.
{
  const raw = JSON.stringify({ events: [] })
  const { status } = await send(raw, { 'content-type': 'application/json' })
  report('بلا مفتاح خدمة', 401, status)
}

// 2. Key, but no signature.
{
  const raw = JSON.stringify({ events: [] })
  const { status } = await send(raw, { 'content-type': 'application/json', authorization: `Bearer ${token}` })
  report('مفتاح بلا توقيع', 403, status)
}

// 3. Key with a signature over different bytes.
{
  const raw = JSON.stringify({ events: [] })
  const headers = { ...signedHeaders('{"tampered":true}'), 'content-type': 'application/json' }
  const { status } = await send(raw, headers)
  report('توقيع لا يطابق المحتوى', 403, status)
}

// 4. An unknown type is refused by name, not half-applied.
{
  const raw = JSON.stringify({ events: [{ eventId: randomUUID(), type: 'nope.created', data: {} }] })
  const { status, json } = await send(raw, signedHeaders(raw))
  report('نوع غير مدعوم', 400, status, json?.results?.[0]?.error || '')
}

if (process.argv.includes('--no-send')) {
  console.log(failures === 0 ? '\nكل الفحوص نجحت' : `\n${failures} فحص فشل`)
  process.exit(failures === 0 ? 0 : 1)
}

// 5. A real lead, signed correctly.
const eventId = randomUUID()
const phone = `+96659${String(Math.floor(Math.random() * 10_000_000)).padStart(7, '0')}`
const raw = JSON.stringify({
  events: [
    {
      eventId,
      type: 'lead.created',
      occurredAt: new Date().toISOString(),
      test: true,
      data: { name: 'عميل اختبار الربط', phone, city: 'الرياض', campaign: 'crm-e2e-check' },
    },
  ],
})
const first = await send(raw, signedHeaders(raw))
report('حدث موقّع صحيحاً', 200, first.status, JSON.stringify(first.json?.results?.[0] || {}))
const ref = first.json?.results?.[0]
console.log(`      الحدث ${eventId} → ${ref?.status} ${ref?.refType || ''} ${ref?.refId || ''}`)
console.log(`      الهاتف التجريبي ${phone}`)

// 6. The same event again must not be applied twice.
const second = await send(raw, signedHeaders(raw))
report('إعادة نفس الحدث', 'duplicate', second.json?.results?.[0]?.status, `refId=${second.json?.results?.[0]?.refId || ''}`)

// 7. Read it back the way the settings page does.
{
  const response = await fetch(`${url}?limit=3`, { headers: { authorization: `Bearer ${token}` } })
  const json = await response.json()
  const found = (json.events || []).find(event => event.eventId === eventId)
  report('قراءة الحدث من الـCRM', 'processed', found?.status, `المجموع ${json.counts?.total ?? '?'}`)
}

console.log(failures === 0 ? '\nكل الفحوص نجحت' : `\n${failures} فحص فشل`)
process.exit(failures === 0 ? 0 : 1)
