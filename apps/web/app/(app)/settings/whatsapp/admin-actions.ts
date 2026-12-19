'use server'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'

export interface AdminResult {
  ok: boolean
  message: string
  detail: string[]
}

const INTERNAL = process.env.API_INTERNAL_URL ?? 'http://localhost:3000'

async function call(path: string, body?: unknown): Promise<{ ok: boolean; status: number; payload: any }> {
  const response = await fetch(`${INTERNAL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      cookie: (await cookies()).toString(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  const payload = await response.json().catch(() => ({}))
  return { ok: response.ok, status: response.status, payload }
}

/** Read every template this WABA has at Meta and store what Meta says. */
export async function syncTemplatesAction(_prev: AdminResult | null, _formData: FormData): Promise<AdminResult> {
  const { ok, status, payload } = await call('/whatsapp/templates/sync', {})
  revalidatePath('/settings/whatsapp')
  return {
    ok: ok && payload?.ok !== false,
    message: ok && payload?.ok ? `قُرئ ${payload.synced ?? 0} قالباً من ميتا.` : payload?.error || `تعذّرت المزامنة (HTTP ${status})`,
    detail: Array.isArray(payload?.templates)
      ? payload.templates.slice(0, 8).map((row: any) => `${row.name} (${row.language}): ${row.status}`)
      : [],
  }
}

/** Submit a new template to Meta. It arrives as PENDING until Meta reviews it. */
export async function createTemplateAction(_prev: AdminResult | null, formData: FormData): Promise<AdminResult> {
  const body = {
    name: String(formData.get('name') ?? '').trim(),
    language: String(formData.get('language') ?? 'ar').trim() || 'ar',
    category: String(formData.get('category') ?? 'UTILITY'),
    body: String(formData.get('body') ?? '').trim(),
    ...(String(formData.get('header') ?? '').trim() ? { header: String(formData.get('header')).trim() } : {}),
    ...(String(formData.get('footer') ?? '').trim() ? { footer: String(formData.get('footer')).trim() } : {}),
  }
  if (!/^[a-z0-9_]{1,120}$/.test(body.name)) {
    return { ok: false, message: 'اسم القالب بحروف إنجليزية صغيرة وأرقام و_ فقط.', detail: [] }
  }
  if (!body.body) return { ok: false, message: 'نص القالب مطلوب.', detail: [] }

  const { ok, status, payload } = await call('/whatsapp/templates', body)
  revalidatePath('/settings/whatsapp')
  return {
    ok: ok && payload?.ok,
    message: ok && payload?.ok ? `أُنشئ القالب عند ميتا وحالته ${payload?.metaStatus ?? 'PENDING'}.` : payload?.error || `رفضت ميتا الطلب (HTTP ${status})`,
    detail: payload?.template ? [`${payload.template.name} (${payload.template.language}) — ${payload.template.status}`] : [],
  }
}

/** Record where and when a contact agreed to be messaged, or that they opted out. */
export async function recordOptInAction(_prev: AdminResult | null, formData: FormData): Promise<AdminResult> {
  const waId = String(formData.get('waId') ?? '').replace(/[^0-9]/g, '')
  const status = String(formData.get('status') ?? 'opted_in')
  const source = String(formData.get('source') ?? 'manual').trim() || 'manual'
  const evidence = String(formData.get('evidence') ?? '').trim()
  if (waId.length < 8) return { ok: false, message: 'رقم غير صالح.', detail: [] }
  if (!evidence) return { ok: false, message: 'اكتب مصدر الموافقة (نموذج، محادثة، مكالمة) — الموافقة بلا مصدر لا تُحتسب.', detail: [] }

  const { ok, status: httpStatus, payload } = await call(`/whatsapp/contacts/${waId}/optin`, {
    status,
    source,
    evidence,
  })
  revalidatePath('/settings/whatsapp')
  return {
    ok: ok && payload?.ok,
    message:
      ok && payload?.ok
        ? status === 'opted_out'
          ? 'سُجّل إيقاف الرسائل لهذا الرقم.'
          : 'سُجّلت الموافقة بمصدرها وتاريخها.'
        : payload?.error || `تعذّر التسجيل (HTTP ${httpStatus})`,
    detail: payload?.recordedAt ? [`الوقت: ${payload.recordedAt}`] : [],
  }
}
