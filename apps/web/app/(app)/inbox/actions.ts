'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { activeAccount } from '@/lib/api';

const INTERNAL = process.env.API_INTERNAL_URL ?? 'http://localhost:3000';

export interface InboxActionResult {
  ok: boolean;
  message: string;
  detail: string[];
}

async function resolveAccountPath(path: string): Promise<string> {
  if (!path.includes('/accounts/@active')) return path;
  return path.replace('/accounts/@active', `/accounts/${(await activeAccount()).id}`);
}

async function call(path: string, method: 'POST' | 'GET', body?: unknown): Promise<{ status: number; payload: any }> {
  const response = await fetch(`${INTERNAL}${await resolveAccountPath(path)}`, {
    method,
    headers: { 'content-type': 'application/json', cookie: (await cookies()).toString() },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  });
  const payload: any = await response.json().catch(() => ({}));
  return { status: response.status, payload };
}

function failure(status: number, payload: any): InboxActionResult {
  const reason =
    payload?.message ||
    payload?.error ||
    (status === 401 || status === 403 ? 'الجلسة لا تسمح بهذا الإجراء' : `HTTP ${status}`);
  return {
    ok: false,
    message: typeof reason === 'string' ? reason : 'لم يتم الإجراء',
    detail: payload?.window?.closesAt ? [`انتهت النافذة عند ${payload.window.closesAt}`] : [],
  };
}

/** A reply typed in the thread. The window rule is the API's, shown here unchanged. */
export async function replyAction(_prev: InboxActionResult | null, formData: FormData): Promise<InboxActionResult> {
  const handle = String(formData.get('handle') ?? '');
  const text = String(formData.get('text') ?? '').trim();
  const templateName = String(formData.get('templateName') ?? '').trim();
  const language = String(formData.get('language') ?? 'ar').trim() || 'ar';
  const kind = String(formData.get('kind') ?? 'text');

  if (!handle) return { ok: false, message: 'محادثة غير معروفة', detail: [] };
  if (kind === 'template' && !templateName) return { ok: false, message: 'اسم القالب مطلوب', detail: [] };
  if (kind === 'text' && !text) return { ok: false, message: 'اكتب نص الرسالة أولاً', detail: [] };

  try {
    const { status, payload } = await call(`/accounts/@active/inbox/conversations/${handle}/messages`, 'POST',
      kind === 'template' ? { template: { name: templateName, language } } : { text });
    revalidatePath(`/inbox/${handle}`);
    if (status < 300 && payload?.ok) {
      return {
        ok: true,
        message: 'خرجت الرسالة عبر واتساب الرسمي',
        detail: [`معرّف ميتا: ${payload?.body?.providerMessageId ?? '—'}`, `الحالة: ${payload?.body?.status ?? 'sent'}`],
      };
    }
    if (status === 409) {
      return {
        ok: false,
        message: payload?.message ?? 'انتهت نافذة الـ24 ساعة',
        detail: [
          payload?.code ? `الرمز: ${payload.code}` : '',
          'القالب المعتمد هو الطريق الوحيد خارج النافذة.',
        ].filter(Boolean),
      };
    }

    // The connector's own words, and only those: its code and its Arabic
    // sentence. A bare status code is never shown to a person.
    const refusal = payload?.refusal;
    const reason =
      refusal?.reason ??
      (typeof payload?.body?.error === 'string' ? payload.body.error : null) ??
      payload?.body?.error?.arabic ??
      payload?.body?.error?.message ??
      payload?.message ??
      'لم تُرسل الرسالة، والسبب غير معروف من هذه الطبقة';
    const detail = [
      refusal?.code ? `الرمز: ${refusal.code}` : '',
      ...(Array.isArray(refusal?.problems) ? refusal.problems : []),
    ].filter(Boolean);
    return { ok: false, message: reason, detail };
  } catch (error: any) {
    return { ok: false, message: 'تعذّر الوصول إلى الـAPI', detail: [String(error?.message || error)] };
  }
}

export async function stateAction(_prev: InboxActionResult | null, formData: FormData): Promise<InboxActionResult> {
  const handle = String(formData.get('handle') ?? '');
  const state = String(formData.get('state') ?? 'open') as 'open' | 'pending' | 'closed';
  try {
    const { status, payload } = await call(`/accounts/@active/inbox/conversations/${handle}/state`, 'POST', { state });
    revalidatePath(`/inbox/${handle}`);
    revalidatePath('/inbox');
    if (status < 300) return { ok: true, message: `حالة المحادثة الآن: ${state}`, detail: [] };
    return failure(status, payload);
  } catch (error: any) {
    return { ok: false, message: 'تعذّر الوصول إلى الـAPI', detail: [String(error?.message || error)] };
  }
}

export async function assignAction(_prev: InboxActionResult | null, formData: FormData): Promise<InboxActionResult> {
  const handle = String(formData.get('handle') ?? '');
  const raw = String(formData.get('assignee') ?? '');
  const assignee = raw === '' ? null : raw;
  try {
    const { status, payload } = await call(`/accounts/@active/inbox/conversations/${handle}/assignee`, 'POST', { assignee });
    revalidatePath(`/inbox/${handle}`);
    revalidatePath('/inbox');
    if (status < 300) return { ok: true, message: assignee ? 'أُسندت المحادثة' : 'أُزيل الإسناد', detail: [] };
    return failure(status, payload);
  } catch (error: any) {
    return { ok: false, message: 'تعذّر الوصول إلى الـAPI', detail: [String(error?.message || error)] };
  }
}

export async function noteAction(_prev: InboxActionResult | null, formData: FormData): Promise<InboxActionResult> {
  const handle = String(formData.get('handle') ?? '');
  const body = String(formData.get('body') ?? '').trim();
  if (!body) return { ok: false, message: 'الملاحظة فارغة', detail: [] };
  try {
    const { status, payload } = await call(`/accounts/@active/inbox/conversations/${handle}/notes`, 'POST', { body });
    revalidatePath(`/inbox/${handle}`);
    if (status < 300) return { ok: true, message: 'حُفظت الملاحظة', detail: ['الملاحظات داخلية ولا تصل للعميل.'] };
    return failure(status, payload);
  } catch (error: any) {
    return { ok: false, message: 'تعذّر الوصول إلى الـAPI', detail: [String(error?.message || error)] };
  }
}

export async function followUpAction(_prev: InboxActionResult | null, formData: FormData): Promise<InboxActionResult> {
  const handle = String(formData.get('handle') ?? '');
  const dueAt = String(formData.get('dueAt') ?? '');
  const note = String(formData.get('note') ?? '').trim();
  const assignee = String(formData.get('assignee') ?? '').trim();
  if (!dueAt) return { ok: false, message: 'حدّد موعد المتابعة', detail: [] };
  try {
    const { status, payload } = await call(`/accounts/@active/inbox/conversations/${handle}/follow-ups`, 'POST', {
      dueAt: new Date(dueAt).toISOString(),
      note: note || null,
      assignee: assignee || null,
    });
    revalidatePath(`/inbox/${handle}`);
    if (status < 300) return { ok: true, message: 'سُجّلت المتابعة', detail: [] };
    return failure(status, payload);
  } catch (error: any) {
    return { ok: false, message: 'تعذّر الوصول إلى الـAPI', detail: [String(error?.message || error)] };
  }
}

export async function followUpStatusAction(_prev: InboxActionResult | null, formData: FormData): Promise<InboxActionResult> {
  const handle = String(formData.get('handle') ?? '');
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? 'done') as 'done' | 'cancelled';
  try {
    const { status: code, payload } = await call(
      `/accounts/@active/inbox/conversations/${handle}/follow-ups/${id}/status`,
      'POST',
      { status },
    );
    revalidatePath(`/inbox/${handle}`);
    if (code < 300) return { ok: true, message: status === 'done' ? 'أُنجزت المتابعة' : 'أُلغيت المتابعة', detail: [] };
    return failure(code, payload);
  } catch (error: any) {
    return { ok: false, message: 'تعذّر الوصول إلى الـAPI', detail: [String(error?.message || error)] };
  }
}

export async function savedReplyAction(_prev: InboxActionResult | null, formData: FormData): Promise<InboxActionResult> {
  const title = String(formData.get('title') ?? '').trim();
  const body = String(formData.get('body') ?? '').trim();
  if (!title || !body) return { ok: false, message: 'العنوان والنص مطلوبان', detail: [] };
  try {
    const { status, payload } = await call(`/accounts/@active/inbox/saved-replies`, 'POST', { title, body });
    revalidatePath('/inbox');
    if (status < 300) return { ok: true, message: 'حُفظ الرد الجاهز', detail: [] };
    return failure(status, payload);
  } catch (error: any) {
    return { ok: false, message: 'تعذّر الوصول إلى الـAPI', detail: [String(error?.message || error)] };
  }
}

export async function markReadAction(handle: string): Promise<void> {
  await call(`/accounts/@active/inbox/conversations/${handle}/read`, 'POST', {}).catch(() => undefined);
  revalidatePath('/inbox');
  revalidatePath(`/inbox/${handle}`);
}
