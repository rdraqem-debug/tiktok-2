'use client'

import { useActionState } from 'react'
import { drainAction, requeueAction, testSendAction, type ActionResult } from './actions'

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
          {state.detail.map(line => (
            <li key={line} className="break-all">
              {line}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function CrmActions() {
  const [testState, test, testPending] = useActionState(testSendAction, initial)
  const [drainState, drain, drainPending] = useActionState(drainAction, initial)
  const [requeueState, requeueNow, requeuePending] = useActionState(requeueAction, initial)

  const button =
    'rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-3 py-1.5 text-[11px] font-medium disabled:opacity-50'

  return (
    <div className="grid gap-4 md:grid-cols-3">
      <div>
        <form action={test}>
          <button type="submit" className={button} disabled={testPending}>
            {testPending ? 'جارٍ الإرسال…' : 'إرسال حدث تجريبي إلى الـCRM'}
          </button>
        </form>
        <p className="mt-2 text-[10px] text-[color:var(--color-muted)]">
          ينشئ عميلاً حقيقياً في الـCRM باسم يبدأ بـ[اختبار]، ويظهر رقم هاتفه هنا بعد الإرسال.
        </p>
        <Result state={testState} />
      </div>

      <div>
        <form action={drain}>
          <button type="submit" className={button} disabled={drainPending}>
            {drainPending ? 'جارٍ التفريغ…' : 'تفريغ الطابور الآن'}
          </button>
        </form>
        <p className="mt-2 text-[10px] text-[color:var(--color-muted)]">
          نفس ما يشغّله الـcron كل دقيقة، يدوياً.
        </p>
        <Result state={drainState} />
      </div>

      <div>
        <form action={requeueNow}>
          <button type="submit" className={button} disabled={requeuePending}>
            {requeuePending ? 'جارٍ الإعادة…' : 'إعادة المحاولة للفاشلة'}
          </button>
        </form>
        <p className="mt-2 text-[10px] text-[color:var(--color-muted)]">
          يعيد صفوف الطابور الميتة إلى الأول ويحاولها فوراً.
        </p>
        <Result state={requeueState} />
      </div>
    </div>
  )
}
