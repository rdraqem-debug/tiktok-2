/**
 * What the WhatsApp connector answered, read the same way everywhere.
 *
 * The connector's own code and Arabic sentence are what a person should see; an
 * unconfigured connector says so by name instead of collapsing into a generic
 * "refused", because the fix is different.
 */
export interface ConnectorAnswer {
  sent: boolean;
  code: string | null;
  reason: string | null;
  messageId: string | null;
}

export function readConnectorAnswer(status: number, ok: boolean, body: unknown): ConnectorAnswer {
  const payload = (body ?? {}) as {
    ok?: boolean;
    messageId?: string | null;
    error?: { code?: number | null; arabic?: string; message?: string } | string | null;
  };
  if (ok && payload.ok) {
    return { sent: true, code: null, reason: null, messageId: payload.messageId ?? null };
  }
  if (status === 503) {
    return {
      sent: false,
      code: 'not_configured',
      reason: typeof payload.error === 'string' ? payload.error : 'ربط واتساب غير مضبوط على هذا الحساب',
      messageId: null,
    };
  }
  if (typeof payload.error === 'string') {
    return { sent: false, code: 'refused', reason: payload.error, messageId: payload.messageId ?? null };
  }
  const error = payload.error ?? null;
  return {
    sent: false,
    code: error?.code != null ? String(error.code) : 'refused',
    reason: error?.arabic ?? error?.message ?? 'رفض الموصل الإرسال',
    messageId: payload.messageId ?? null,
  };
}
