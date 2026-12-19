import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api, type WhatsAppMessageRow, type WhatsAppState } from '@/lib/api';
import { WhatsAppTestForm } from './whatsapp-actions';
import { OptInAdmin, TemplateAdmin } from './admin-forms';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

const STATUS_LABEL: Record<string, string> = {
  received: 'وصلت',
  queued: 'في الطابور',
  sent: 'أرسلتها ميتا',
  delivered: 'وصلت للجهاز',
  read: 'قُرئت',
  failed: 'فشلت',
};

function when(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'medium' });
}

/** Phone numbers are personal data: the page shows the tail only, never the whole number. */
function maskNumber(value: string | null | undefined): string {
  const digits = String(value ?? '').replace(/[^0-9]/g, '');
  if (digits.length < 4) return '—';
  return `•••${digits.slice(-3)}`;
}

function tone(status: string): 'approved' | 'rejected' | 'neutral' {
  if (status === 'delivered' || status === 'read' || status === 'sent' || status === 'received') return 'approved';
  if (status === 'failed') return 'rejected';
  return 'neutral';
}

export default async function WhatsAppSettingsPage() {
  const [state, messages, templates, contacts] = await Promise.all([
    api.whatsappState(),
    api.whatsappMessages(25),
    api.whatsappTemplates(),
    api.whatsappContacts(50),
  ]);

  if (!state) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>واتساب — Cloud API</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-[12px] text-[color:var(--color-muted)]">
            تعذّرت قراءة حالة الربط. إما أن الجلسة انتهت (سجّل الدخول من جديد)، أو أن الـAPI لا يستجيب.
          </p>
        </CardContent>
      </Card>
    );
  }

  const view = state as WhatsAppState;
  const live = view.live;
  const verified = live?.ok ? String(live.state?.codeVerificationStatus ?? '') : '';
  const displayNumber = live?.ok ? String(live.state?.displayPhoneNumber ?? '') : '';
  const verifiedName = live?.ok ? String(live.state?.verifiedName ?? '') : '';
  const quality = live?.ok ? String(live.state?.qualityRating ?? '') : '';

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>واتساب — WhatsApp Cloud API (رسمي)</CardTitle>
          <Badge tone={view.configured ? 'approved' : 'rejected'}>
            {view.configured ? (view.mode === 'production' ? 'مضبوط — إنتاج' : 'مضبوط — تجريبي') : 'غير مضبوط'}
          </Badge>
        </CardHeader>
        <CardContent className="grid gap-3 text-[12px] md:grid-cols-2">
          <div className="space-y-1">
            <p>
              <span className="text-[color:var(--color-muted)]">معرّف رقم واتساب (Phone number ID): </span>
              {view.phoneNumberId || '—'}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">الرقم كما تعرضه ميتا: </span>
              {live?.ok ? `${displayNumber || '—'} — ${verifiedName || '—'}` : '—'}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">حالة التحقق: </span>
              {live?.ok ? `${verified || '—'}${quality ? ` · جودة ${quality}` : ''}` : live ? `تعذّرت القراءة: ${live.error}` : '—'}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">حساب واتساب للأعمال (WABA): </span>
              {view.businessAccountId || 'غير مضبوط'}
            </p>
          </div>
          <div className="space-y-1">
            <p className="break-all">
              <span className="text-[color:var(--color-muted)]">رابط الـwebhook الذي يوضع في Meta: </span>
              https://tiktok.rdraqeem.com{view.webhookPath}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">كلمة تحقق الـwebhook: </span>
              {view.verifyTokenSet ? 'مضبوطة (لا تُعرض)' : 'غير مضبوطة'}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">سر التطبيق (توقيع الـwebhook): </span>
              {view.appSecretSet ? 'مضبوط' : 'غير مضبوط'}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">رمز الوصول: </span>
              {view.accessTokenSet ? 'مضبوط' : 'غير مضبوط'}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">مفتاح الـCRM (الإرسال من صندوق الوارد): </span>
              {view.relayConfigured ? 'مضبوط' : 'غير مضبوط'}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">طابور الـCRM: </span>
              {view.crmConfigured ? 'مضبوط' : 'غير مضبوط — الرسائل الواردة ستُخزَّن ولا تصل للـCRM'}
            </p>
          </div>
          {view.problems.length > 0 && (
            <ul className="md:col-span-2 space-y-1 rounded-[8px] bg-[color:var(--color-surface-2)] p-3 text-[11px] text-[color:var(--color-muted)]">
              {view.problems.map((problem) => (
                <li key={problem}>• {problem}</li>
              ))}
            </ul>
          )}
          {view.mode === 'sandbox' && view.testRecipients.length > 0 && (
            <p className="md:col-span-2 text-[11px] text-[color:var(--color-muted)]">
              الوضع التجريبي: ميتا لا تسلّم إلا إلى أرقام الاختبار المسجلة:{' '}
              {view.testRecipients.map((number) => maskNumber(number)).join('، ')}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>ما جرى فعلاً</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">من جدول الموصل نفسه، لا من الذاكرة</span>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 text-[12px] md:grid-cols-6">
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">وارد (الكل)</p>
            <p className="text-lg font-semibold">{view.local.totals.inbound}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">صادر (الكل)</p>
            <p className="text-lg font-semibold">{view.local.totals.outbound}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">وصلت للجهاز</p>
            <p className="text-lg font-semibold">{view.local.totals.delivered}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">قُرئت</p>
            <p className="text-lg font-semibold">{view.local.totals.read}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">فشلت</p>
            <p className="text-lg font-semibold">{view.local.totals.failed}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">آخر 24 ساعة</p>
            <p className="text-[12px] font-medium">
              {view.local.since24h.inbound} داخل · {view.local.since24h.outbound} خارج
            </p>
          </div>
          <div className="md:col-span-3">
            <p className="text-[11px] text-[color:var(--color-muted)]">آخر رسالة واردة</p>
            <p className="text-[12px]">
              {view.local.lastInbound
                ? `${when(view.local.lastInbound.createdAt)} — ${view.local.lastInbound.contactName || maskNumber(view.local.lastInbound.waId)}: ${String(view.local.lastInbound.body ?? '').slice(0, 80)}`
                : 'لا شيء بعد'}
            </p>
          </div>
          <div className="md:col-span-3">
            <p className="text-[11px] text-[color:var(--color-muted)]">آخر رسالة صادرة</p>
            <p className="text-[12px]">
              {view.local.lastOutbound
                ? `${when(view.local.lastOutbound.createdAt)} — ${STATUS_LABEL[view.local.lastOutbound.status] || view.local.lastOutbound.status} — ${view.local.lastOutbound.providerMessageId || 'بلا معرّف'}`
                : 'لا شيء بعد'}
            </p>
          </div>
          <div className="md:col-span-6">
            <p className="text-[11px] text-[color:var(--color-muted)]">آخر فشل وسببه</p>
            <p className="text-[12px]">
              {view.local.lastFailure
                ? `${when(view.local.lastFailure.createdAt)} — ${maskNumber(view.local.lastFailure.waId)} — ${view.local.lastFailure.errorMessage || view.local.lastFailure.errorTitle || 'بلا سبب مسجّل'}`
                : 'لا يوجد'}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>إرسال حقيقي</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            {!view.configured
              ? 'غير مضبوط: الإرسال مرفوض عندنا قبل أن يصل إلى ميتا'
              : view.mode === 'sandbox'
                ? 'رقم اختبار ميتا: لا يصل إلا إلى الأرقام المسجلة في التطبيق'
                : 'إنتاج: يصل إلى أي رقم واتساب'}
          </span>
        </CardHeader>
        <CardContent>
          <WhatsAppTestForm defaultTo="" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>ما ينقص للانطلاق</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">بالترتيب، وكل بند مما نستطيع التحقق منه فعلاً</span>
        </CardHeader>
        <CardContent className="grid gap-2 text-[12px]">
          {(view.goLive ?? []).map((step) => (
            <div key={step.key} className="flex items-start justify-between gap-3 border-b border-[color:var(--color-line)] pb-2 last:border-0">
              <div>
                <p className="font-medium">{step.label}</p>
                <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">{step.detail}</p>
              </div>
              <Badge tone={step.done ? 'approved' : 'rejected'}>{step.done ? 'تم' : 'ناقص'}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>القوالب</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            لا يُرسل قالب إلا إذا كانت حالته APPROVED هنا — والحالة تُقرأ من ميتا لا تُفترض
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[620px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الاسم</th>
                <th className="px-4 py-2 font-medium">اللغة</th>
                <th className="px-4 py-2 font-medium">الفئة</th>
                <th className="px-4 py-2 font-medium">الحالة عند ميتا</th>
                <th className="px-4 py-2 font-medium">آخر قراءة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {(templates ?? []).map((template: any) => (
                <tr key={template.id}>
                  <td className="px-4 py-2">{template.name}</td>
                  <td className="px-4 py-2">{template.language}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{template.category || '—'}</td>
                  <td className="px-4 py-2">
                    <Badge tone={String(template.status).toUpperCase() === 'APPROVED' ? 'approved' : 'rejected'}>
                      {statusLabel(template.status)}
                    </Badge>
                    {template.rejectedReason && (
                      <p className="mt-1 text-[10px] text-[color:var(--color-muted)]">{template.rejectedReason}</p>
                    )}
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{when(template.lastSyncedAt)}</td>
                </tr>
              ))}
              {(templates ?? []).length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-4 text-center text-[11px] text-[color:var(--color-muted)]">
                    لا قوالب معروفة بعد. زامن من ميتا أو أنشئ قالباً.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="p-4">
            <TemplateAdmin />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>الموافقة والنافذة</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            قالب يحتاج موافقة مسجلة بمصدرها؛ والرد الحر يحتاج نافذة 24 ساعة مفتوحة
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">العميل</th>
                <th className="px-4 py-2 font-medium">الموافقة</th>
                <th className="px-4 py-2 font-medium">مصدرها</th>
                <th className="px-4 py-2 font-medium">النافذة</th>
                <th className="px-4 py-2 font-medium">من إعلان</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {(contacts ?? []).map((contact: any) => (
                <tr key={contact.waId}>
                  <td className="px-4 py-2 text-[11px]">
                    {contact.contactName || ''} <span className="text-[color:var(--color-muted)]">+{maskNumber(contact.waId)}</span>
                  </td>
                  <td className="px-4 py-2">
                    <Badge tone={contact.optIn?.status === 'opted_in' ? 'approved' : contact.optIn?.status === 'opted_out' ? 'rejected' : 'neutral'}>
                      {contact.optIn?.status === 'opted_in' ? 'موافق' : contact.optIn?.status === 'opted_out' ? 'موقوف' : 'لا شيء'}
                    </Badge>
                  </td>
                  <td className="px-4 py-2 text-[10px] text-[color:var(--color-muted)]">
                    {contact.optIn?.source || '—'} {contact.optIn?.recordedAt ? `· ${when(contact.optIn.recordedAt)}` : ''}
                  </td>
                  <td className="px-4 py-2 text-[11px]">
                    {contact.window?.open ? `مفتوحة حتى ${when(contact.window.expiresAt)}` : 'مغلقة — قالب فقط'}
                  </td>
                  <td className="px-4 py-2 text-[10px] text-[color:var(--color-muted)]">
                    {contact.ctwaClid ? `نعم (${String(contact.ctwaClid).slice(0, 10)}…)` : '—'}
                  </td>
                </tr>
              ))}
              {(contacts ?? []).length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-4 text-center text-[11px] text-[color:var(--color-muted)]">
                    لا محادثات بعد.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="p-4">
            <OptInAdmin />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>آخر {messages?.length ?? 0} رسالة</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">بمعرّف ميتا وحالة كل رسالة وسجل الـCRM الذي أنشأته</span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[860px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الاتجاه</th>
                <th className="px-4 py-2 font-medium">الطرف الآخر</th>
                <th className="px-4 py-2 font-medium">النص</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium">معرّف ميتا</th>
                <th className="px-4 py-2 font-medium">سجل الـCRM</th>
                <th className="px-4 py-2 font-medium">الوقت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {(messages ?? []).map((message: WhatsAppMessageRow) => (
                <tr key={message.id}>
                  <td className="px-4 py-2">{message.direction === 'inbound' ? 'وارد' : 'صادر'}</td>
                  <td className="px-4 py-2 text-[11px]">
                    {message.contactName || ''} <span className="text-[color:var(--color-muted)]">+{maskNumber(message.waId)}</span>
                  </td>
                  <td className="px-4 py-2 text-[11px]">{String(message.body ?? '').slice(0, 70)}</td>
                  <td className="px-4 py-2">
                    <Badge tone={tone(message.status)}>{statusLabel(message.status)}</Badge>
                    {message.errorMessage && (
                      <p className="mt-1 text-[10px] text-[color:var(--color-muted)]">{message.errorMessage.slice(0, 120)}</p>
                    )}
                  </td>
                  <td className="px-4 py-2 text-[10px] text-[color:var(--color-muted)]">
                    {message.providerMessageId ? `${message.providerMessageId.slice(0, 18)}…` : '—'}
                  </td>
                  <td className="px-4 py-2 text-[10px] text-[color:var(--color-muted)]">
                    {message.crmRefId ? `${message.crmRefType} / ${message.crmRefId.slice(0, 8)}…` : message.crmEventId ? 'في طابور الـCRM' : '—'}
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{when(message.createdAt)}</td>
                </tr>
              ))}
              {(messages ?? []).length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-4 text-center text-[11px] text-[color:var(--color-muted)]">
                    لا رسائل بعد. أول رسالة واردة من العميل تظهر هنا وفي محادثته في الـCRM.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
