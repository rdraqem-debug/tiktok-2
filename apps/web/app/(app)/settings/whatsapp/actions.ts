'use server'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'

export interface ActionResult {
  ok: boolean
  message: string
  detail: string[]
}

const INTERNAL = process.env.API_INTERNAL_URL ?? 'http://localhost:3000'

/**
 * Sends one real message through the connector, as the signed-in person: the
 * API does the signing, the storing and the reporting, and its answer is shown
 * here unchanged so the page never claims more than Meta said.
 */
export async function sendTestAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const to = String(formData.get('to') ?? '').trim()
  const kind = String(formData.get('kind') ?? 'text')
  const text = String(formData.get('text') ?? '').trim()
  const templateName = String(formData.get('templateName') ?? '').trim()
  const language = String(formData.get('language') ?? 'ar').trim() || 'ar'
  const params = String(formData.get('params') ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

  if (!to) return { ok: false, message: 'اكتب رقم المستلم أولاً (أرقام فقط مع رمز الدولة).', detail: [] }

  const body =
    kind === 'template'
      ? { to, template: { name: templateName, language, ...(params.length ? { bodyParams: params } : {}) } }
      : { to, text }

  if (kind === 'template' && !templateName) {
    return { ok: false, message: 'اسم القالب مطلوب لإرسال قالب.', detail: [] }
  }
  if (kind === 'text' && !text) {
    return { ok: false, message: 'نص الرسالة مطلوب.', detail: [] }
  }

  try {
    const response = await fetch(`${INTERNAL}/whatsapp/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: (await cookies()).toString() },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    })
    const payload: any = await response.json().catch(() => ({}))
    revalidatePath('/settings/whatsapp')

    if (response.ok && payload?.ok) {
      return {
        ok: true,
        message: 'قبلت ميتا الرسالة.',
        detail: [
          `معرّف ميتا: ${payload?.providerMessageId ?? '—'}`,
          `حالتنا للسجل: ${payload?.status ?? 'sent'}`,
          'الحالة النهائية (delivered / read) تصل من الـwebhook وتظهر في الجدول أدناه.',
        ],
      }
    }

    return {
      ok: false,
      message: payload?.error?.arabic || payload?.error || 'لم تُرسل الرسالة.',
      detail: [
        payload?.error?.code ? `رمز ميتا: ${payload.error.code}` : '',
        payload?.error?.message ? `نص ميتا: ${payload.error.message}` : '',
        response.status ? `HTTP ${response.status}` : '',
      ].filter(Boolean),
    }
  } catch (error: any) {
    return { ok: false, message: 'تعذّر الوصول إلى الـAPI.', detail: [String(error?.message || error)] }
  }
}
