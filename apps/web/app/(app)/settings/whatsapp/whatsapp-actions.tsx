'use client'

import { useActionState, useState } from 'react'
import { sendTestAction, type ActionResult } from './actions'

const initial: ActionResult | null = null

function Result({ state }: { state: ActionResult | null }) {
  if (!state) return null
  return (
    <div
      className={`mt-3 rounded-[8px] border px-3 py-2 text-[11px] ${
        state.ok
          ? 'border-[color:var(--color-line)] bg-[color:var(--color-surface-2)]'
          : 'border-[color:var(--color-danger,#b42318)]/40 bg-[color:var(--color-surface-2)]'
      }`}
    >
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

const field =
  'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]'

export function WhatsAppTestForm({ defaultTo }: { defaultTo: string }) {
  const [state, action, pending] = useActionState(sendTestAction, initial)
  const [kind, setKind] = useState<'text' | 'template'>('text')

  return (
    <form action={action} className="grid gap-3 md:grid-cols-2">
      <label className="text-[11px]">
        رقم المستلم
        <input name="to" defaultValue={defaultTo} placeholder="9665xxxxxxxx" className={`mt-1 ${field}`} />
      </label>

      <label className="text-[11px]">
        نوع الرسالة
        <select
          name="kind"
          value={kind}
          onChange={(event) => setKind(event.target.value === 'template' ? 'template' : 'text')}
          className={`mt-1 ${field}`}
        >
          <option value="text">رد حر (داخل نافذة 24 ساعة)</option>
          <option value="template">قالب معتمد (يفتح المحادثة)</option>
        </select>
      </label>

      {kind === 'text' ? (
        <label className="text-[11px] md:col-span-2">
          النص
          <textarea name="text" rows={3} placeholder="اكتب الرسالة كما ستصل للعميل" className={`mt-1 ${field}`} />
        </label>
      ) : (
        <>
          <label className="text-[11px]">
            اسم القالب
            <input name="templateName" placeholder="hello_world" className={`mt-1 ${field}`} />
          </label>
          <label className="text-[11px]">
            اللغة
            <input name="language" defaultValue="ar" className={`mt-1 ${field}`} />
          </label>
          <label className="text-[11px] md:col-span-2">
            متغيرات الجسم (بينها فاصلة، بالترتيب)
            <input name="params" placeholder="اسم العميل, رقم الحجز" className={`mt-1 ${field}`} />
          </label>
        </>
      )}

      <div className="md:col-span-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-3 py-1.5 text-[11px] font-medium disabled:opacity-50"
        >
          {pending ? 'جارٍ الإرسال…' : 'أرسل رسالة حقيقية عبر Cloud API'}
        </button>
        <p className="mt-2 text-[10px] text-[color:var(--color-muted)]">
          تمر الرسالة من ميتا فعلاً: تُسجَّل عندنا بمعرّفها، وحالتها (sent / delivered / read / failed) تُحدَّث من الـwebhook.
        </p>
        <Result state={state} />
      </div>
    </form>
  )
}
