'use client';

import { useActionState, useEffect, useState } from 'react';
import {
  assignAction,
  followUpAction,
  followUpStatusAction,
  markReadAction,
  noteAction,
  replyAction,
  savedReplyAction,
  stateAction,
  type InboxActionResult,
} from './actions';

const field =
  'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';
const button = 'rounded-[8px] border border-[color:var(--color-line)] px-3 py-1.5 text-[11px] hover:bg-[color:var(--color-surface-2)]';

function Result({ state }: { state: InboxActionResult | null }) {
  if (!state) return null;
  return (
    <div
      className={`mt-2 rounded-[8px] border px-3 py-2 text-[11px] ${
        state.ok
          ? 'border-[color:var(--color-line)] bg-[color:var(--color-surface-2)]'
          : 'border-[color:var(--color-danger)]/40 bg-[color:var(--color-surface-2)]'
      }`}
    >
      <p className={state.ok ? 'font-medium' : 'font-medium text-[color:var(--color-danger)]'}>{state.message}</p>
      {state.detail.length > 0 ? (
        <ul className="mt-1 space-y-0.5 text-[color:var(--color-muted)]">
          {state.detail.map((line) => (
            <li key={line} className="break-all">
              {line}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Opening a thread marks it read for this person only; nobody else's count moves. */
export function MarkRead({ handle }: { handle: string }) {
  useEffect(() => {
    void markReadAction(handle);
  }, [handle]);
  return null;
}

export function ReplyBox({
  handle,
  windowOpen,
  windowReason,
  savedReplies,
}: {
  handle: string;
  windowOpen: boolean;
  windowReason: string | null;
  savedReplies: Array<{ id: string; title: string; body: string }>;
}) {
  const [state, action, pending] = useActionState(replyAction, null);
  const [kind, setKind] = useState<'text' | 'template'>(windowOpen ? 'text' : 'template');
  const [text, setText] = useState('');

  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="handle" value={handle} />
      <div className="flex flex-wrap items-center gap-2">
        <select
          name="kind"
          value={kind}
          onChange={(event) => setKind(event.target.value === 'template' ? 'template' : 'text')}
          className="rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1 text-[11px]"
        >
          <option value="text">رد حر</option>
          <option value="template">قالب معتمد</option>
        </select>
        {!windowOpen && kind === 'text' ? (
          <span className="text-[11px] text-[color:var(--color-warn)]">{windowReason ?? 'النافذة مغلقة'}</span>
        ) : null}
        {savedReplies.length > 0 && kind === 'text' ? (
          <select
            onChange={(event) => {
              const picked = savedReplies.find((reply) => reply.id === event.target.value);
              if (picked) setText(picked.body);
            }}
            defaultValue=""
            className="rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1 text-[11px]"
          >
            <option value="">رد جاهز…</option>
            {savedReplies.map((reply) => (
              <option key={reply.id} value={reply.id}>
                {reply.title}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {kind === 'text' ? (
        <textarea
          name="text"
          rows={3}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="اكتب الرد كما سيصل للعميل"
          className={field}
        />
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          <label className="text-[11px]">
            اسم القالب
            <input name="templateName" placeholder="hello_world" className={`mt-1 ${field}`} />
          </label>
          <label className="text-[11px]">
            اللغة
            <input name="language" defaultValue="ar" className={`mt-1 ${field}`} />
          </label>
        </div>
      )}

      <div className="flex items-center gap-2">
        <button type="submit" disabled={pending} className={button}>
          {pending ? 'جارٍ الإرسال…' : 'إرسال عبر واتساب'}
        </button>
        <span className="text-[10px] text-[color:var(--color-muted)]">
          يخرج من الرقم الرسمي ويسجّل معرّف ميتا وحالته
        </span>
      </div>
      <Result state={state} />
    </form>
  );
}

const STATE_TARGETS: Array<{ value: 'open' | 'pending' | 'closed'; label: string }> = [
  { value: 'open', label: 'إعادة فتحها' },
  { value: 'pending', label: 'تعليقها' },
  { value: 'closed', label: 'إغلاقها' },
];

export function StateControls({ handle, state }: { handle: string; state: string }) {
  const [result, action, pending] = useActionState(stateAction, null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {STATE_TARGETS.map((target) => (
        <form key={target.value} action={action}>
          <input type="hidden" name="handle" value={handle} />
          <input type="hidden" name="state" value={target.value} />
          <button type="submit" disabled={pending || state === target.value} className={button}>
            {target.label}
          </button>
        </form>
      ))}
      <Result state={result} />
    </div>
  );
}

/** Saved replies are written once and picked from the reply box afterwards. */
export function SavedReplyForm() {
  const [result, action, pending] = useActionState(savedReplyAction, null);
  return (
    <form action={action} className="grid gap-2">
      <input name="title" placeholder="عنوان الرد الجاهز" className={field} />
      <textarea name="body" rows={2} placeholder="نص الرد الجاهز كما سيصل للعميل" className={field} />
      <button type="submit" disabled={pending} className={button}>
        حفظ رد جاهز
      </button>
      <Result state={result} />
    </form>
  );
}

export function AssignForm({
  handle,
  assignee,
  assignees,
}: {
  handle: string;
  assignee: string | null;
  assignees: Array<{ subject: string; email: string; displayName: string | null }>;
}) {
  const [result, action, pending] = useActionState(assignAction, null);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="handle" value={handle} />
      <select name="assignee" defaultValue={assignee ?? ''} className={field}>
        <option value="">غير مسندة</option>
        {assignees.map((person) => (
          <option key={person.subject} value={person.subject}>
            {person.displayName ? `${person.displayName} — ${person.email}` : person.email}
          </option>
        ))}
      </select>
      <button type="submit" disabled={pending} className={button}>
        حفظ الإسناد
      </button>
      <Result state={result} />
    </form>
  );
}

export function NoteForm({ handle }: { handle: string }) {
  const [result, action, pending] = useActionState(noteAction, null);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="handle" value={handle} />
      <textarea name="body" rows={2} placeholder="ملاحظة داخلية لا تصل للعميل" className={field} />
      <button type="submit" disabled={pending} className={button}>
        إضافة ملاحظة
      </button>
      <Result state={result} />
    </form>
  );
}

export function FollowUpForm({
  handle,
  assignee,
}: {
  handle: string;
  assignee: string | null;
}) {
  const [result, action, pending] = useActionState(followUpAction, null);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="handle" value={handle} />
      <input type="hidden" name="assignee" value={assignee ?? ''} />
      <input type="datetime-local" name="dueAt" className={field} />
      <input name="note" placeholder="ما المطلوب في هذا الموعد؟" className={field} />
      <button type="submit" disabled={pending} className={button}>
        جدولة متابعة
      </button>
      <Result state={result} />
    </form>
  );
}

export function FollowUpActions({ handle, id }: { handle: string; id: string }) {
  const [result, action, pending] = useActionState(followUpStatusAction, null);
  return (
    <form action={action} className="flex items-center gap-1">
      <input type="hidden" name="handle" value={handle} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" name="status" value="done" disabled={pending} className={button}>
        تم
      </button>
      <button type="submit" name="status" value="cancelled" disabled={pending} className={button}>
        إلغاء
      </button>
      <Result state={result} />
    </form>
  );
}
