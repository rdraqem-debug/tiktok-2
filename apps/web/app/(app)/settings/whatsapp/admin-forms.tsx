'use client'

import { useActionState, useState } from 'react'
import { createTemplateAction, recordOptInAction, syncTemplatesAction, type AdminResult } from './admin-actions'

const initial: AdminResult | null = null
const field =
  'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]'
const button =
  'rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-3 py-1.5 text-[11px] font-medium disabled:opacity-50'

function Result({ state }: { state: AdminResult | null }) {
  if (!state) return null
  return (
    <div className="mt-3 rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-3 py-2 text-[11px]">
      <p className="font-medium">{state.message}</p>
      {state.detail.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-[color:var(--color-muted)]">
          {state.detail.map((line) => (
            <li key={line} className="break-all">
              {line}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function TemplateAdmin() {
  const [syncState, sync, syncing] = useActionState(syncTemplatesAction, initial)
  const [createState, create, creating] = useActionState(createTemplateAction, initial)

  return (
    <div className="grid gap-5 md:grid-cols-2">
      <div>
        <form action={sync}>
          <button type="submit" className={button} disabled={syncing}>
            {syncing ? 'جارٍ القراءة من ميتا…' : 'مزامنة القوالب من ميتا'}
          </button>
        </form>
        <p className="mt-2 text-[10px] text-[color:var(--color-muted)]">
          تقرأ القوالب وحالتها من حساب واتساب للأعمال، ولا تُنشئ شيئاً.
        </p>
        <Result state={syncState} />
      </div>

      <div>
        <form action={create} className="grid gap-2">
          <input name="name" placeholder="اسم القالب (order_update)" className={field} />
          <div className="grid grid-cols-2 gap-2">
            <input name="language" defaultValue="ar" className={field} />
            <select name="category" defaultValue="UTILITY" className={field}>
              <option value="UTILITY">خدمي</option>
              <option value="MARKETING">تسويقي</option>
              <option value="AUTHENTICATION">تحقق</option>
            </select>
          </div>
          <input name="header" placeholder="عنوان (اختياري)" className={field} />
          <textarea name="body" rows={3} placeholder="نص القالب، المتغيرات مثل {{1}}" className={field} />
          <input name="footer" placeholder="تذييل (اختياري)" className={field} />
          <button type="submit" className={button} disabled={creating}>
            {creating ? 'جارٍ الإرسال لميتا…' : 'أنشئ قالباً عند ميتا'}
          </button>
        </form>
        <Result state={createState} />
      </div>
    </div>
  )
}

export function OptInAdmin() {
  const [state, action, pending] = useActionState(recordOptInAction, initial)
  const [status, setStatus] = useState<'opted_in' | 'opted_out'>('opted_in')

  return (
    <form action={action} className="grid gap-2 md:grid-cols-2">
      <input name="waId" placeholder="رقم العميل (9665xxxxxxxx)" className={field} />
      <select name="status" value={status} onChange={(event) => setStatus(event.target.value as 'opted_in' | 'opted_out')} className={field}>
        <option value="opted_in">موافقة على الرسائل</option>
        <option value="opted_out">إيقاف الرسائل</option>
      </select>
      <input name="source" defaultValue="manual" placeholder="المصدر (web_form, phone_call…)" className={field} />
      <input name="evidence" placeholder="أين ومتى أُخذت الموافقة (رابط النموذج، رقم المحادثة)" className={field} />
      <div className="md:col-span-2">
        <button type="submit" className={button} disabled={pending}>
          {pending ? 'جارٍ التسجيل…' : 'سجّل القرار'}
        </button>
        <p className="mt-2 text-[10px] text-[color:var(--color-muted)]">
          الموافقة بلا مصدر لا تُحتسب: القالب لا يُرسل إلا لرقم له موافقة مسجلة، والإيقاف يمنع كل إرسال.
        </p>
        <Result state={state} />
      </div>
    </form>
  )
}
