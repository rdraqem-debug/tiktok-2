'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

const input =
  'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';

const TRIGGERS = [
  { value: 'tracking_event', label: 'حدث تتبع (اسم الحدث)' },
  { value: 'booking_created', label: 'حجز جديد' },
  { value: 'conversation_state', label: 'انتقال المحادثة إلى حالة' },
  { value: 'inbound_message', label: 'رسالة واردة' },
  { value: 'no_reply', label: 'لا رد خلال ساعات' },
] as const;

const STEP_KINDS = [
  { value: 'send_template', label: 'إرسال قالب' },
  { value: 'wait', label: 'انتظار' },
  { value: 'branch', label: 'تفريع' },
  { value: 'end', label: 'نهاية' },
] as const;

interface StepState {
  kind: string;
  template: string;
  language: string;
  params: string;
  hours: string;
  on: string;
  campaignId: string;
  thenPosition: string;
  elsePosition: string;
}

function emptyStep(kind = 'send_template'): StepState {
  return {
    kind,
    template: '',
    language: 'ar',
    params: '',
    hours: '24',
    on: 'replied',
    campaignId: '',
    thenPosition: '0',
    elsePosition: '0',
  };
}

function fromJourney(journey?: {
  name: string;
  trigger: Record<string, unknown>;
  sendCapPerTick: number;
  steps: Array<{ kind: string; config: Record<string, unknown> }>;
}) {
  if (!journey) {
    return {
      name: '',
      triggerKind: 'tracking_event',
      eventName: 'Purchase',
      state: 'open',
      hours: '24',
      cap: '20',
      steps: [emptyStep(), emptyStep('end')],
    };
  }
  return {
    name: journey.name,
    triggerKind: String(journey.trigger.kind ?? 'tracking_event'),
    eventName: String(journey.trigger.eventName ?? ''),
    state: String(journey.trigger.state ?? 'open'),
    hours: String(journey.trigger.hours ?? 24),
    cap: String(journey.sendCapPerTick ?? 20),
    steps: journey.steps.map((step) => ({
      kind: step.kind,
      template: String(step.config.template ?? ''),
      language: String(step.config.language ?? 'ar'),
      params: Array.isArray(step.config.params) ? (step.config.params as string[]).join(', ') : '',
      hours: String(step.config.hours ?? 24),
      on: String(step.config.on ?? 'replied'),
      campaignId: String(step.config.campaignId ?? ''),
      thenPosition: String(step.config.thenPosition ?? 0),
      elsePosition: String(step.config.elsePosition ?? 0),
    })),
  };
}

/**
 * The journey editor. Steps are rows, so adding one is adding a row; the
 * trigger is the same. Nothing here decides anything the API would not: the
 * send rules live in the engine and in the WhatsApp connector.
 */
export function JourneyForm({
  accountId,
  journey,
}: {
  accountId: string;
  journey?: {
    id: string;
    name: string;
    trigger: Record<string, unknown>;
    sendCapPerTick: number;
    steps: Array<{ kind: string; config: Record<string, unknown> }>;
  };
}) {
  const router = useRouter();
  const initial = fromJourney(journey);
  const [open, setOpen] = useState(!journey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(initial.name);
  const [triggerKind, setTriggerKind] = useState(initial.triggerKind);
  const [eventName, setEventName] = useState(initial.eventName);
  const [state, setState] = useState(initial.state);
  const [hours, setHours] = useState(initial.hours);
  const [cap, setCap] = useState(initial.cap);
  const [steps, setSteps] = useState<StepState[]>(initial.steps);

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        تعديل الرحلة
      </Button>
    );
  }

  const payload = () => ({
    name,
    sendCapPerTick: Number(cap) || 20,
    trigger: {
      kind: triggerKind,
      ...(triggerKind === 'tracking_event' ? { eventName } : {}),
      ...(triggerKind === 'conversation_state' ? { state } : {}),
      ...(triggerKind === 'no_reply' ? { hours: Number(hours) || 24 } : {}),
    },
    steps: steps.map((step) => ({
      kind: step.kind,
      config:
        step.kind === 'send_template'
          ? {
              template: step.template,
              language: step.language || 'ar',
              params: step.params
                .split(',')
                .map((value) => value.trim())
                .filter((value) => value.length > 0),
            }
          : step.kind === 'wait'
            ? { hours: Number(step.hours) || 24 }
            : step.kind === 'branch'
              ? {
                  on: step.on,
                  ...(step.on === 'campaign' ? { campaignId: step.campaignId } : {}),
                  thenPosition: Number(step.thenPosition) || 0,
                  elsePosition: Number(step.elsePosition) || 0,
                }
              : {},
    })),
  });

  return (
    <form
      className="flex w-full flex-col gap-3 rounded-[10px] border border-[color:var(--color-line)] p-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
          const response = await fetch(
            journey ? `/api/accounts/${accountId}/journeys/${journey.id}` : `/api/accounts/${accountId}/journeys`,
            { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload()) },
          );
          if (!response.ok) {
            const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
            setError(body?.error?.message ?? `HTTP ${response.status}`);
            return;
          }
          const saved = (await response.json()) as { id?: string };
          if (!journey) setOpen(false);
          router.refresh();
          if (!journey && saved?.id) router.push(`/journeys/${saved.id}`);
        } catch {
          setError('تعذّر الوصول إلى الخادم');
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-2 md:grid-cols-2">
        <label className="text-[11px] text-[color:var(--color-muted)]">
          اسم الرحلة
          <input className={input} value={name} onChange={(event) => setName(event.target.value)} required />
        </label>
        <label className="text-[11px] text-[color:var(--color-muted)]">
          المُشغِّل
          <select className={input} value={triggerKind} onChange={(event) => setTriggerKind(event.target.value)}>
            {TRIGGERS.map((trigger) => (
              <option key={trigger.value} value={trigger.value}>
                {trigger.label}
              </option>
            ))}
          </select>
        </label>
        {triggerKind === 'tracking_event' ? (
          <label className="text-[11px] text-[color:var(--color-muted)]">
            اسم الحدث (مثل Purchase)
            <input className={input} dir="ltr" value={eventName} onChange={(event) => setEventName(event.target.value)} />
          </label>
        ) : null}
        {triggerKind === 'conversation_state' ? (
          <label className="text-[11px] text-[color:var(--color-muted)]">
            الحالة
            <select className={input} value={state} onChange={(event) => setState(event.target.value)}>
              <option value="open">مفتوحة</option>
              <option value="pending">معلّقة</option>
              <option value="closed">مغلقة</option>
            </select>
          </label>
        ) : null}
        {triggerKind === 'no_reply' ? (
          <label className="text-[11px] text-[color:var(--color-muted)]">
            عدد الساعات بلا رد
            <input className={input} type="number" min={1} value={hours} onChange={(event) => setHours(event.target.value)} />
          </label>
        ) : null}
        <label className="text-[11px] text-[color:var(--color-muted)]">
          سقف الإرسال في الدورة (الفرامل)
          <input className={input} type="number" min={1} value={cap} onChange={(event) => setCap(event.target.value)} />
        </label>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-[11px] text-[color:var(--color-muted)]">الخطوات بالترتيب</p>
        {steps.map((step, index) => (
          <div key={index} className="flex flex-wrap items-end gap-2 rounded-[8px] border border-[color:var(--color-line)] p-2">
            <span className="text-[11px] text-[color:var(--color-muted)]">{index + 1}</span>
            <select
              className={`${input} w-40`}
              value={step.kind}
              onChange={(event) =>
                setSteps((current) => current.map((item, i) => (i === index ? { ...item, kind: event.target.value } : item)))
              }
            >
              {STEP_KINDS.map((kind) => (
                <option key={kind.value} value={kind.value}>
                  {kind.label}
                </option>
              ))}
            </select>
            {step.kind === 'send_template' ? (
              <>
                <input
                  className={`${input} w-44`}
                  dir="ltr"
                  placeholder="اسم القالب"
                  value={step.template}
                  onChange={(event) =>
                    setSteps((current) => current.map((item, i) => (i === index ? { ...item, template: event.target.value } : item)))
                  }
                />
                <input
                  className={`${input} w-20`}
                  dir="ltr"
                  placeholder="ar"
                  value={step.language}
                  onChange={(event) =>
                    setSteps((current) => current.map((item, i) => (i === index ? { ...item, language: event.target.value } : item)))
                  }
                />
                <input
                  className={`${input} w-56`}
                  placeholder="المعاملات بالترتيب، مفصولة بفاصلة"
                  value={step.params}
                  onChange={(event) =>
                    setSteps((current) => current.map((item, i) => (i === index ? { ...item, params: event.target.value } : item)))
                  }
                />
              </>
            ) : null}
            {step.kind === 'wait' ? (
              <input
                className={`${input} w-24`}
                type="number"
                min={1}
                value={step.hours}
                onChange={(event) =>
                  setSteps((current) => current.map((item, i) => (i === index ? { ...item, hours: event.target.value } : item)))
                }
              />
            ) : null}
            {step.kind === 'branch' ? (
              <>
                <select
                  className={`${input} w-40`}
                  value={step.on}
                  onChange={(event) =>
                    setSteps((current) => current.map((item, i) => (i === index ? { ...item, on: event.target.value } : item)))
                  }
                >
                  <option value="replied">هل رد؟</option>
                  <option value="booked">هل حجز؟</option>
                  <option value="campaign">هل جاء من حملة؟</option>
                </select>
                {step.on === 'campaign' ? (
                  <input
                    className={`${input} w-32`}
                    dir="ltr"
                    placeholder="camp_1"
                    value={step.campaignId}
                    onChange={(event) =>
                      setSteps((current) => current.map((item, i) => (i === index ? { ...item, campaignId: event.target.value } : item)))
                    }
                  />
                ) : null}
                <input
                  className={`${input} w-20`}
                  type="number"
                  min={0}
                  title="رقم الخطوة عند التحقق"
                  value={step.thenPosition}
                  onChange={(event) =>
                    setSteps((current) => current.map((item, i) => (i === index ? { ...item, thenPosition: event.target.value } : item)))
                  }
                />
                <input
                  className={`${input} w-20`}
                  type="number"
                  min={0}
                  title="رقم الخطوة عند عدم التحقق"
                  value={step.elsePosition}
                  onChange={(event) =>
                    setSteps((current) => current.map((item, i) => (i === index ? { ...item, elsePosition: event.target.value } : item)))
                  }
                />
              </>
            ) : null}
            <Button
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => setSteps((current) => current.filter((_, i) => i !== index))}
            >
              حذف
            </Button>
          </div>
        ))}
        <div>
          <Button size="sm" type="button" variant="outline" onClick={() => setSteps((current) => [...current, emptyStep()])}>
            خطوة جديدة
          </Button>
        </div>
      </div>

      {error ? <p className="text-[11px] text-[color:var(--color-danger)]">{error}</p> : null}
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={busy || name.trim().length < 2}>
          {busy ? 'جارٍ الحفظ…' : journey ? 'احفظ التعديلات' : 'أنشئ الرحلة'}
        </Button>
        {journey ? (
          <Button size="sm" type="button" variant="outline" onClick={() => setOpen(false)}>
            إغلاق
          </Button>
        ) : null}
      </div>
    </form>
  );
}
