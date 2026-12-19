'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { CampaignPreview } from '@/lib/types';

/** The BODY text of a stored template, or null when the row carries no body. */
function bodyOf(components: unknown): string | null {
  if (!Array.isArray(components)) return null;
  for (const component of components as Array<{ type?: string; text?: string }>) {
    if (String(component?.type ?? '').toUpperCase() === 'BODY' && typeof component.text === 'string') {
      return component.text;
    }
  }
  return null;
}

/** The positional placeholders the template declares, in order. */
function placeholders(body: string | null): number[] {
  if (!body) return [];
  const found = new Set<number>();
  for (const match of body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) found.add(Number(match[1]));
  return [...found].sort((a, b) => a - b);
}


const input =
  'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';

/**
 * The composer. The count and the rendered text come from the API's preview,
 * which resolves the same audience the send will resolve - so what is shown
 * here is what would go out, before anything is written or sent.
 */
export function MessageCampaignForm({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [templateName, setTemplateName] = useState('umrah_offer');
  const [language, setLanguage] = useState('ar');
  const [bindings, setBindings] = useState<Array<{ kind: 'fixed' | 'name' | 'phone' | 'campaign'; value: string }>>([
    { kind: 'fixed', value: '' },
  ]);
  const [audienceKind, setAudienceKind] = useState<'filter' | 'crm_selection'>('filter');
  const [optIn, setOptIn] = useState('opted_in');
  const [windowState, setWindowState] = useState('any');
  const [conversationState, setConversationState] = useState('any');
  const [inactiveDays, setInactiveDays] = useState('');
  const [crmPhones, setCrmPhones] = useState('');
  const [preview, setPreview] = useState<CampaignPreview | null>(null);
  const [templateBodies, setTemplateBodies] = useState<Array<{ name: string; language: string; components: unknown }>>(
    [],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The stored template bodies, so the composer can say what every recipient
  // will actually read before anything is created.
  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch('/api/whatsapp/templates');
        if (!response.ok) return;
        const payload = (await response.json()) as unknown;
        const rows = Array.isArray(payload)
          ? payload
          : ((payload as { templates?: unknown[] } | null)?.templates ?? []);
        setTemplateBodies(
          (rows as Array<{ name?: string; language?: string; components?: unknown }>)
            .filter((row) => typeof row?.name === 'string')
            .map((row) => ({
              name: String(row.name),
              language: String(row.language ?? ''),
              components: row.components,
            })),
        );
      } catch {
        // A missing template list only costs the warning; the API still refuses
        // an unapproved template at preview and at send.
      }
    })();
  }, []);

  const activeTemplate =
    templateBodies.find((row) => row.name === templateName && row.language === language) ??
    templateBodies.find((row) => row.name === templateName);
  const warningBody = bodyOf(activeTemplate?.components);
  const declaredParams = placeholders(warningBody);
  const missingParams = declaredParams.filter((index) => {
    const binding = bindings[index - 1];
    return !binding || (binding.kind === 'fixed' && binding.value.trim().length === 0);
  });
  const setBinding = (index: number, next: { kind?: 'fixed' | 'name' | 'phone' | 'campaign'; value?: string }) => {
    setBindings((current) => {
      const copy = [...current];
      while (copy.length < declaredParams.length) copy.push({ kind: 'fixed', value: '' });
      const previous = copy[index] ?? { kind: 'fixed' as const, value: '' };
      copy[index] = { kind: next.kind ?? previous.kind, value: next.value ?? previous.value };
      return copy;
    });
  };
  const paramList = declaredParams.map((index) => {
    const binding = bindings[index - 1] ?? { kind: 'fixed' as const, value: '' };
    if (binding.kind === 'name') return 'اسم العميل';
    if (binding.kind === 'phone') return 'الجوال';
    if (binding.kind === 'campaign') return 'الحملة المنسوبة';
    return binding.value.trim();
  });

  const body = () => ({
    name,
    templateName,
    templateLanguage: language,
    templateParams: bindings
      .slice(0, Math.max(declaredParams.length, 1))
      .map((binding) => (binding.kind === 'fixed' ? binding.value.trim() : { field: binding.kind })),
    audience:
      audienceKind === 'filter'
        ? {
            kind: 'filter' as const,
            optIn,
            window: windowState,
            state: conversationState,
            ...(inactiveDays ? { inactiveDays: Number(inactiveDays) } : {}),
          }
        : {
            kind: 'crm_selection' as const,
            contacts: crmPhones
              .split(/[\s,]+/)
              .map((value) => value.trim())
              .filter((value) => value.length >= 6)
              .map((phone) => ({ phone })),
          },
  });

  const call = async (label: string, path: string) => {
    setBusy(label);
    setError(null);
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body()),
      });
      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        const errorBody = payload as { error?: { message?: string } } | null;
        setError(errorBody?.error?.message ?? `HTTP ${response.status}`);
        return;
      }
      if (label === 'preview') setPreview(payload as unknown as CampaignPreview);
      if (label === 'create') {
        const created = payload as { id?: string } | null;
        setName('');
        router.refresh();
        if (created?.id) router.push(`/messages/${created.id}`);
      }
    } catch {
      setError('تعذّر الوصول إلى الخادم');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 md:grid-cols-2">
        <label className="text-[11px] text-[color:var(--color-muted)]">
          اسم الحملة
          <input className={input} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          القالب المعتمد
          <input className={input} dir="ltr" value={templateName} onChange={(event) => setTemplateName(event.target.value)} />
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          اللغة
          <input className={input} dir="ltr" value={language} onChange={(event) => setLanguage(event.target.value)} />
        </label>
        <div className="text-[11px] text-[color:var(--color-muted)] md:col-span-2">
          معاملات القالب (بالترتيب: كل معامل إما قيمة ثابتة للحملة أو حقل يُقرأ من كل مستلم)
          {declaredParams.length === 0 ? (
            <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">هذا القالب لا يعلن أي معامل.</p>
          ) : (
            <div className="mt-1 flex flex-col gap-1">
              {declaredParams.map((index) => {
                const binding = bindings[index - 1] ?? { kind: 'fixed' as const, value: '' };
                return (
                  <div key={index} className="flex flex-wrap items-center gap-2">
                    <span className="w-10 text-center text-[color:var(--color-muted)]" dir="ltr">{`{{${index}}}`}</span>
                    <select
                      className={`${input} max-w-[160px]`}
                      value={binding.kind}
                      onChange={(event) =>
                        setBinding(index - 1, { kind: event.target.value as 'fixed' | 'name' | 'phone' | 'campaign' })
                      }
                    >
                      <option value="fixed">قيمة ثابتة</option>
                      <option value="name">اسم العميل</option>
                      <option value="phone">الجوال</option>
                      <option value="campaign">الحملة المنسوبة</option>
                    </select>
                    {binding.kind === 'fixed' ? (
                      <input
                        className={`${input} max-w-[220px]`}
                        value={binding.value}
                        onChange={(event) => setBinding(index - 1, { value: event.target.value })}
                        placeholder="القيمة"
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
          <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">
            المدينة غير متاحة: قاعدة الـCRM لا تحمل حقل مدينة.
          </p>
        </div>
      </div>

      {warningBody ? (
        <div className="rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] p-2 text-[11px]">
          <p className="text-[color:var(--color-danger)]">
            تنبيه: أي معامل تُتركه «قيمة ثابتة» سيصل به كل المستلمين كما هو — الاسم الثابت يعني أن الجميع سيُحيَّون بنفس
            الاسم. اربط الاسم بحقل «اسم العميل» ليأخذ كل واحد اسمه.
          </p>
          <p className="mt-1 text-[color:var(--color-muted)]">
            نص القالب: {warningBody}
          </p>
          <p className="mt-1 text-[color:var(--color-muted)]">
            المعاملات: {paramList.map((entry, index) => `{{${index + 1}}} = ${entry || 'فارغ'}`).join(' · ')}
          </p>
          {missingParams.length > 0 ? (
            <p className="mt-1 text-[color:var(--color-danger)]">
              ناقص: القالب يعلن {declaredParams.length} معاملات، ولم تُدخل القيمة رقم {missingParams.join('، ')} — ستظهر
              كما هي {missingParams.map((index) => `{{${index}}}`).join(' ')}.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="rounded-[8px] border border-[color:var(--color-line)] p-2">
        <p className="mb-2 text-[11px] text-[color:var(--color-muted)]">الجمهور</p>
        <div className="mb-2 flex gap-2">
          <Button
            size="sm"
            type="button"
            variant={audienceKind === 'filter' ? 'default' : 'outline'}
            onClick={() => setAudienceKind('filter')}
          >
            جهات اتصال بفلتر
          </Button>
          <Button
            size="sm"
            type="button"
            variant={audienceKind === 'crm_selection' ? 'default' : 'outline'}
            onClick={() => setAudienceKind('crm_selection')}
          >
            عملاء من الـCRM
          </Button>
        </div>
        {audienceKind === 'filter' ? (
          <div className="grid gap-2 md:grid-cols-4">
            <label className="text-[11px] text-[color:var(--color-muted)]">
              الموافقة
              <select className={input} value={optIn} onChange={(event) => setOptIn(event.target.value)}>
                <option value="any">الكل</option>
                <option value="opted_in">موافق</option>
                <option value="opted_out">طلب الإيقاف</option>
              </select>
            </label>
            <label className="text-[11px] text-[color:var(--color-muted)]">
              نافذة الـ24 ساعة
              <select className={input} value={windowState} onChange={(event) => setWindowState(event.target.value)}>
                <option value="any">الكل</option>
                <option value="open">مفتوحة</option>
                <option value="closed">مغلقة</option>
              </select>
            </label>
            <label className="text-[11px] text-[color:var(--color-muted)]">
              حالة المحادثة
              <select
                className={input}
                value={conversationState}
                onChange={(event) => setConversationState(event.target.value)}
              >
                <option value="any">الكل</option>
                <option value="open">مفتوحة</option>
                <option value="pending">معلّقة</option>
                <option value="closed">مغلقة</option>
              </select>
            </label>
            <label className="text-[11px] text-[color:var(--color-muted)]">
              صامت منذ (أيام)
              <input className={input} type="number" min={1} value={inactiveDays} onChange={(event) => setInactiveDays(event.target.value)} />
            </label>
          </div>
        ) : (
          <label className="text-[11px] text-[color:var(--color-muted)]">
            أرقام العملاء (سطر أو فاصلة لكل رقم)
            <textarea
              className={input}
              dir="ltr"
              rows={3}
              value={crmPhones}
              onChange={(event) => setCrmPhones(event.target.value)}
              placeholder="+966500001111, +971503260610"
            />
          </label>
        )}
        <p className="mt-2 text-[11px] text-[color:var(--color-muted)]">
          الجمهور المحفوظ في صفحة الجماهير تعريف بلا أعضاء، فلا يصلح كمصدر للمرسل إليهم؛ اختر فلترًا على جهات اتصالنا أو
          عملاء من الـCRM.
        </p>
      </div>

      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="button" variant="outline" disabled={busy !== null} onClick={() => void call('preview', `/api/accounts/${accountId}/messages/campaigns/preview`)}>
          {busy === 'preview' ? 'جارٍ الحساب…' : 'اعرض العدد والمعاينة'}
        </Button>
        <Button size="sm" type="button" disabled={busy !== null || name.trim().length < 2} onClick={() => void call('create', `/api/accounts/${accountId}/messages/campaigns`)}>
          {busy === 'create' ? 'جارٍ الإنشاء…' : 'أنشئ الحملة'}
        </Button>
      </div>

      {preview ? (
        <div className="rounded-[8px] border border-[color:var(--color-line)] p-2 text-[12px]">
          <p>
            المستلمون: <strong>{preview.recipientCount}</strong>
            {preview.note ? ` · ${preview.note}` : ''}
          </p>
          <p className={preview.templateApproved ? 'text-[color:var(--color-ok)]' : 'text-[color:var(--color-danger)]'}>
            {preview.templateApproved ? 'القالب معتمد' : (preview.templateProblem ?? 'القالب غير معتمد')}
          </p>
          <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">النص كما سيصل:</p>
          <p className="mt-1 rounded bg-[color:var(--color-surface-2)] p-2 text-[12px]">{preview.rendered.body ?? '—'}</p>
          {preview.recipients.length > 0 ? (
            <div className="mt-2 max-h-56 overflow-y-auto">
              <table className="w-full text-right text-[11px]">
                <thead className="text-[color:var(--color-muted)]">
                  <tr>
                    <th className="px-2 py-1 font-normal">المستلم</th>
                    <th className="px-2 py-1 font-normal">الاسم</th>
                    <th className="px-2 py-1 font-normal">النص كما سيصل إليه</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.recipients.slice(0, 50).map((recipient) => (
                    <tr key={recipient.contactKey} className="border-t border-[color:var(--color-line)]">
                      <td className="px-2 py-1" dir="ltr">{recipient.contactKey}</td>
                      <td className="px-2 py-1">{recipient.name ?? '—'}</td>
                      <td className="px-2 py-1">{recipient.wouldSend ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
