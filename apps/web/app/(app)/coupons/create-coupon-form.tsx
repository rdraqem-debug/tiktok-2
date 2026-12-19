'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAccountId } from '@/components/account-provider';

type Kind = 'percent' | 'fixed' | 'free_item';

const field = 'h-9 w-full rounded-[9px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 text-[12px]';
const label = 'flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]';

/**
 * Creates a coupon through the real endpoint. Every restriction on the form is
 * one the API enforces too; nothing here is decorative.
 */
export function CreateCouponForm() {
  const accountId = useAccountId();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('percent');

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (key: string): string => String(form.get(key) ?? '').trim();
        const number = (key: string): number | undefined => {
          const value = text(key);
          return value === '' ? undefined : Number(value);
        };
        const body: Record<string, unknown> = {
          code: text('code'),
          name: text('name'),
          kind,
          value: number('value'),
        };
        if (kind === 'free_item' && text('freeItemName')) body.freeItemName = text('freeItemName');
        if (number('minSpend')) body.minSpend = number('minSpend');
        if (text('market')) body.market = text('market');
        if (number('maxUses')) body.maxUses = number('maxUses');
        if (number('perCustomerLimit')) body.perCustomerLimit = number('perCustomerLimit');
        if (text('validUntil')) body.validUntil = new Date(text('validUntil')).toISOString();

        setBusy(true);
        setError(null);
        setDone(null);
        try {
          const response = await fetch(`/api/accounts/${accountId}/coupons`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          });
          if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as
              | { error?: { message?: string; details?: unknown } }
              | null;
            const details = payload?.error?.details;
            const first =
              Array.isArray(details) && details.length > 0
                ? String((details[0] as { message?: string }).message ?? '')
                : '';
            setError(payload?.error?.message ?? `HTTP ${response.status}`);
            if (first) setError(`${payload?.error?.message ?? 'خطأ'} — ${first}`);
            return;
          }
          const created = (await response.json()) as { code: string };
          setDone(`تم إنشاء ${created.code}`);
          (event.target as HTMLFormElement).reset();
          router.refresh();
        } catch {
          setError('تعذر الوصول للخادم');
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <label className={label}>
          الكود
          <input name="code" required minLength={3} maxLength={32} placeholder="RAQEEM20" className={field} dir="ltr" />
        </label>
        <label className={label}>
          الاسم
          <input name="name" required maxLength={120} placeholder="خصم رمضان" className={field} />
        </label>
        <label className={label}>
          نوع الخصم
          <select
            name="kind"
            className={field}
            value={kind}
            onChange={(event) => setKind(event.target.value as Kind)}
          >
            <option value="percent">نسبة %</option>
            <option value="fixed">مبلغ ثابت</option>
            <option value="free_item">صنف مجاني</option>
          </select>
        </label>
        <label className={label}>
          {kind === 'percent' ? 'النسبة' : kind === 'fixed' ? 'المبلغ' : 'قيمة الصنف'}
          <input name="value" required type="number" step="0.01" min="0.01" className={field} dir="ltr" />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {kind === 'free_item' ? (
          <label className={label}>
            اسم الصنف
            <input name="freeItemName" required maxLength={120} placeholder="فحص مكيف" className={field} />
          </label>
        ) : null}
        <label className={label}>
          أقل قيمة للحجز
          <input name="minSpend" type="number" step="0.01" min="0.01" className={field} dir="ltr" />
        </label>
        <label className={label}>
          السوق
          <select name="market" className={field} defaultValue="">
            <option value="">كل الأسواق</option>
            <option value="SA">السعودية SA</option>
            <option value="AE">الإمارات AE</option>
            <option value="EG">مصر EG</option>
          </select>
        </label>
        <label className={label}>
          أقصى عدد استخدامات
          <input name="maxUses" type="number" min="1" step="1" className={field} dir="ltr" />
        </label>
        <label className={label}>
          حد كل عميل
          <input name="perCustomerLimit" type="number" min="1" step="1" className={field} dir="ltr" />
        </label>
        <label className={label}>
          ينتهي في
          <input name="validUntil" type="datetime-local" className={field} dir="ltr" />
        </label>
      </div>

      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? '...' : 'أنشئ الكوبون'}
        </Button>
        {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
        {done ? <span className="text-[11px] text-[color:var(--color-ok)]">{done}</span> : null}
      </div>
    </form>
  );
}
