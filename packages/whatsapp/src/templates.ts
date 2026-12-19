import { and, eq } from 'drizzle-orm';
import { whatsappTemplates, type Database, type WhatsappTemplateRow } from '@raqeem/db';
import type { WhatsAppConfig } from './config';
import { newId } from './store';
import type { GraphError } from './types';
import type { FetchLike } from './client';

/**
 * Templates, and the rule that makes them safe: nothing leaves unless Meta has
 * approved it. The row is the local mirror; Meta is the authority, and every
 * sync replaces what we know with what Meta says.
 */

export interface MetaTemplate {
  id: string;
  name: string;
  language: string;
  status: string;
  category?: string;
  components?: unknown[];
  rejected_reason?: string;
}

export interface TemplateInput {
  name: string;
  language: string;
  category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
  /** Meta's component array: HEADER / BODY / FOOTER / BUTTONS. */
  components: unknown[];
}

function wabaUrl(config: WhatsAppConfig): string {
  return `${config.graphBaseUrl}/${config.apiVersion}/${config.businessAccountId}`;
}

async function readJson(response: Response): Promise<any> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { error: { message: text.slice(0, 300) } };
  }
}

function graphError(body: any): GraphError {
  const error = body?.error ?? body;
  return {
    code: Number.isFinite(Number(error?.code)) ? Number(error.code) : null,
    subcode: null,
    title: error?.type ? String(error.type) : null,
    message: String(error?.error_user_msg || error?.message || 'رفضت ميتا الطلب').slice(0, 400),
    arabic: 'رفضت ميتا الطلب. السبب كما ورد منها في الأسفل.',
  };
}

/** Upsert one template as Meta described it. */
export async function saveTemplate(db: Database, template: MetaTemplate): Promise<void> {
  const now = new Date();
  const values = {
    name: template.name,
    language: template.language,
    category: template.category ?? null,
    status: String(template.status || 'UNKNOWN').toUpperCase(),
    metaTemplateId: template.id ?? null,
    rejectedReason: template.rejected_reason ?? null,
    components: (template.components as unknown[] | undefined) ?? null,
    lastSyncedAt: now,
    raw: template as unknown as Record<string, unknown>,
    updatedAt: now,
  };
  const existing = await db
    .select({ id: whatsappTemplates.id })
    .from(whatsappTemplates)
    .where(and(eq(whatsappTemplates.name, template.name), eq(whatsappTemplates.language, template.language)))
    .limit(1);
  if (existing[0]) {
    await db.update(whatsappTemplates).set(values).where(eq(whatsappTemplates.id, existing[0].id));
    return;
  }
  await db.insert(whatsappTemplates).values({ id: newId('watpl'), createdAt: now, ...values });
}

/** Read every template this WABA has, and store what Meta says. */
export async function syncTemplates(
  db: Database,
  config: WhatsAppConfig,
  fetchImpl?: FetchLike,
): Promise<{ ok: boolean; synced: number; error?: GraphError }> {
  if (!config.businessAccountId) {
    return {
      ok: false,
      synced: 0,
      error: {
        code: null,
        subcode: null,
        title: 'missing_waba',
        message: 'WHATSAPP_BUSINESS_ACCOUNT_ID غير مضبوط',
        arabic: 'معرّف حساب واتساب للأعمال (WABA) غير مضبوط، فلا يمكن قراءة القوالب من ميتا.',
      },
    };
  }
  const doFetch = fetchImpl ?? (globalThis.fetch as FetchLike);
  const fields = 'id,name,status,category,language,components,rejected_reason';
  let after: string | undefined;
  let synced = 0;

  for (let page = 0; page < 10; page += 1) {
    const url = `${wabaUrl(config)}/message_templates?fields=${fields}&limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`;
    const response = await doFetch(url, {
      headers: { authorization: `Bearer ${config.accessToken}` },
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    const body = await readJson(response);
    if (!response.ok) return { ok: false, synced, error: graphError(body) };

    const rows: MetaTemplate[] = Array.isArray(body?.data) ? body.data : [];
    for (const row of rows) {
      await saveTemplate(db, row);
      synced += 1;
    }
    after = body?.paging?.next ? body?.paging?.cursors?.after : undefined;
    if (!after || rows.length === 0) break;
  }
  return { ok: true, synced };
}

/** Create a template at Meta and store the answer (usually PENDING). */
export async function createTemplate(
  db: Database,
  config: WhatsAppConfig,
  input: TemplateInput,
  fetchImpl?: FetchLike,
): Promise<{ ok: boolean; template?: WhatsappTemplateRow; error?: GraphError; metaStatus?: string }> {
  if (!config.businessAccountId) {
    return {
      ok: false,
      error: {
        code: null,
        subcode: null,
        title: 'missing_waba',
        message: 'WHATSAPP_BUSINESS_ACCOUNT_ID غير مضبوط',
        arabic: 'معرّف حساب واتساب للأعمال (WABA) غير مضبوط، فلا يمكن إنشاء قالب عند ميتا.',
      },
    };
  }
  const doFetch = fetchImpl ?? (globalThis.fetch as FetchLike);
  const response = await doFetch(`${wabaUrl(config)}/message_templates`, {
    method: 'POST',
    headers: { authorization: `Bearer ${config.accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      name: input.name,
      language: input.language,
      category: input.category,
      components: input.components,
    }),
    signal: AbortSignal.timeout(config.timeoutMs),
  });
  const body = await readJson(response);
  if (!response.ok) return { ok: false, error: graphError(body) };

  const template: MetaTemplate = {
    id: String(body?.id ?? ''),
    name: input.name,
    language: input.language,
    category: input.category,
    status: String(body?.status ?? 'PENDING'),
    components: input.components,
  };
  await saveTemplate(db, template);
  const stored = await templateState(db, input.name, input.language);
  return { ok: true, template: stored ?? undefined, metaStatus: template.status };
}

export async function templateState(
  db: Database,
  name: string,
  language: string,
): Promise<WhatsappTemplateRow | null> {
  const rows = await db
    .select()
    .from(whatsappTemplates)
    .where(and(eq(whatsappTemplates.name, name), eq(whatsappTemplates.language, language)))
    .limit(1);
  return rows[0] ?? null;
}

export async function listTemplates(db: Database): Promise<WhatsappTemplateRow[]> {
  return db.select().from(whatsappTemplates).orderBy(whatsappTemplates.name);
}

/**
 * The gate every template send passes: the template must be APPROVED here. If
 * we have never seen it, that is a refusal too, with the instruction to sync.
 */
export async function approvedTemplate(
  db: Database,
  name: string,
  language: string,
): Promise<{ ok: boolean; reason?: string; code?: string; row?: WhatsappTemplateRow }> {
  const row = await templateState(db, name, language);
  if (!row) {
    return {
      ok: false,
      code: 'template_unknown',
      reason: `القالب ${name} (${language}) غير معروف عندنا: اضغط «مزامنة القوالب» ليُقرأ من ميتا أولاً.`,
    };
  }
  const status = String(row.status || '').toUpperCase();
  if (status !== 'APPROVED') {
    return {
      ok: false,
      code: 'template_not_approved',
      reason:
        status === 'REJECTED'
          ? `القالب ${name} مرفوض من ميتا${row.rejectedReason ? `: ${row.rejectedReason}` : ''}. عدّله أو أنشئ غيره.`
          : `القالب ${name} حالته ${status} وليس معتمداً بعد، فلا يمكن إرساله.`,
      row,
    };
  }
  return { ok: true, row };
}
