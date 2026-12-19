'use server'

import { revalidatePath } from 'next/cache'
import { drainOutbox, enqueueEvent, loadCrmConfig, requeue } from '@raqeem/crm'
import { crmDb } from './store'

export interface ActionResult {
  ok: boolean
  message: string
  detail: string[]
}

function testPhone(): string {
  // A real-looking Saudi mobile that no real customer holds: 9665 + 8 digits,
  // with a leading 9 in the subscriber part so it is easy to spot and delete.
  const tail = String(Math.floor(Math.random() * 10_000_000)).padStart(7, '0')
  return `+96659${tail}`
}

/**
 * Sends one real event end to end: it is written to the outbox, posted to the
 * CRM with its signature, and the answer is reported as the CRM gave it.
 */
export async function testSendAction(_prev: ActionResult | null, _formData: FormData): Promise<ActionResult> {
  const config = loadCrmConfig()
  if (!config) {
    return { ok: false, message: 'الربط غير مضبوط: راجع الإعدادات الناقصة بالأعلى.', detail: [] }
  }
  const db = crmDb()
  const phone = testPhone()
  const { eventId } = await enqueueEvent(db, {
    type: 'lead.created',
    test: true,
    data: {
      name: 'عميل تجريبي من نظام تيك توك',
      phone,
      city: 'الرياض',
      campaign: 'اختبار الربط بالـCRM',
      serviceType: 'maintenance',
    },
  })

  const report = await drainOutbox({ db, config, limit: 5 })
  revalidatePath('/settings/crm')

  const row = report.rows.find(r => r.eventId === eventId)
  const detail = [
    `رقم الحدث: ${eventId}`,
    `الهاتف التجريبي: ${phone}`,
    row?.refId ? `سجل الـCRM: ${row.refType} / ${row.refId}` : '',
    row?.error ? `سبب الرفض: ${row.error}` : '',
  ].filter(Boolean)

  if (row?.status === 'processed' || row?.status === 'duplicate') {
    return {
      ok: true,
      message: row.status === 'duplicate' ? 'الحدث وصل الـCRM سابقاً (لم يُطبَّق مرتين).' : 'الحدث وصل الـCRM وتم إنشاء السجل.',
      detail,
    }
  }
  return { ok: false, message: `لم يصل الحدث: ${row?.error || 'فشل الإرسال'}`, detail }
}

/** Drain the queue now instead of waiting for the cron tick. */
export async function drainAction(_prev: ActionResult | null, _formData: FormData): Promise<ActionResult> {
  const config = loadCrmConfig()
  if (!config) return { ok: false, message: 'الربط غير مضبوط.', detail: [] }
  const report = await drainOutbox({ db: crmDb(), config })
  revalidatePath('/settings/crm')
  return {
    ok: report.failed === 0 && report.dead === 0,
    message: `تمت محاولة ${report.claimed} حدثاً: ${report.delivered} وصل، ${report.failed} للتعويض، ${report.dead} ميت.`,
    detail: report.error ? [report.error] : [],
  }
}

/** Put the dead-letter rows back in the queue and try them once. */
export async function requeueAction(_prev: ActionResult | null, _formData: FormData): Promise<ActionResult> {
  const config = loadCrmConfig()
  if (!config) return { ok: false, message: 'الربط غير مضبوط.', detail: [] }
  const db = crmDb()
  const count = await requeue(db)
  const report = await drainOutbox({ db, config })
  revalidatePath('/settings/crm')
  return {
    ok: true,
    message: `أُعيد ${count} حدثاً إلى الطابور، ووصل منها ${report.delivered} الآن.`,
    detail: [],
  }
}
