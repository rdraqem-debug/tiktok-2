import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { fetchCrmEvents, fetchCrmHealth, loadCrmConfig, crmConfigProblems, outboxStats, recentDeliveries } from '@raqeem/crm';
import { CrmActions } from './crm-actions';
import { crmDb, hasDatabase, requireSession } from './store';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

const TYPE_LABEL: Record<string, string> = {
  'lead.created': 'عميل محتمل جديد',
  'lead.updated': 'تحديث عميل محتمل',
  'conversation.started': 'بدء محادثة',
  'message.received': 'رسالة واردة',
  'booking.created': 'حجز جديد',
};

const STATUS_LABEL: Record<string, string> = {
  pending: 'في الطابور',
  delivering: 'قيد الإرسال',
  delivered: 'وصل',
  dead: 'ميت',
  processed: 'تم',
  duplicate: 'مكرر',
  failed: 'فشل',
  received: 'مستلم',
};

function when(value: Date | string | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'medium' });
}

function tone(status: string): 'approved' | 'rejected' | 'neutral' {
  if (status === 'delivered' || status === 'processed') return 'approved';
  if (status === 'dead' || status === 'failed' || status === 'rejected') return 'rejected';
  return 'neutral';
}

export default async function CrmSettingsPage() {
  await requireSession();

  const problems = crmConfigProblems();
  const config = loadCrmConfig();
  const database = hasDatabase();

  const db = database ? crmDb() : null;
  const stats = db ? await outboxStats(db) : null;
  const deliveries = db ? await recentDeliveries(db, 8) : [];

  const [health, remote] = config
    ? await Promise.all([fetchCrmHealth(config.baseUrl), fetchCrmEvents(config, { limit: 8 })])
    : [null, null];

  const connected = !!config && !!health?.ok;
  const crmWebhooks = health?.body?.checks?.webhooks;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>الربط بنظام الـCRM</CardTitle>
          <Badge tone={connected ? 'approved' : 'rejected'}>{connected ? 'متصل' : 'غير متصل'}</Badge>
        </CardHeader>
        <CardContent className="grid gap-3 text-[12px] md:grid-cols-2">
          <div className="space-y-1">
            <p>
              <span className="text-[color:var(--color-muted)]">عنوان الـCRM: </span>
              {config?.baseUrl || '—'}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">مفتاح الخدمة: </span>
              {config ? `موجود (${config.serviceToken.slice(0, 8)}…)` : 'غير مضبوط'}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">السر المشترك (HMAC): </span>
              {config ? `موجود (${config.hmacSecret.length} حرفاً)` : 'غير مضبوط'}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">قاعدة بيانات الطابور: </span>
              {database ? 'متصلة' : 'غير مضبوطة'}
            </p>
          </div>
          <div className="space-y-1">
            <p>
              <span className="text-[color:var(--color-muted)]">حالة الـCRM نفسها: </span>
              {health ? (health.ok ? `سليم (${health.body?.status || 'ok'})` : `لا يستجيب: ${health.error || 'خطأ'}`) : '—'}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">طابور الاستقبال عند الـCRM: </span>
              {crmWebhooks
                ? `${crmWebhooks.backlog ?? 0} متأخر، ${crmWebhooks.deadLast24h ?? 0} ميت في 24 ساعة، آخر استقبال ${when(crmWebhooks.lastReceivedAt)}`
                : '—'}
            </p>
            <p>
              <span className="text-[color:var(--color-muted)]">آخر حدث وصله الـCRM: </span>
              {stats?.lastDeliveredAt ? when(stats.lastDeliveredAt) : 'لا شيء بعد'}
            </p>
            <p className="break-all">
              <span className="text-[color:var(--color-muted)]">آخر فشل: </span>
              {stats?.lastFailure
                ? `${when(stats.lastFailure.at)} — ${stats.lastFailure.type}: ${stats.lastFailure.error || 'بلا سبب مسجّل'}${
                    stats.lastFailure.statusCode ? ` (HTTP ${stats.lastFailure.statusCode})` : ''
                  }`
                : 'لا يوجد'}
            </p>
          </div>
          {problems.length > 0 && (
            <ul className="md:col-span-2 space-y-1 rounded-[8px] bg-[color:var(--color-surface-2)] p-3 text-[11px] text-[color:var(--color-muted)]">
              {problems.map(problem => (
                <li key={problem}>• {problem}</li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>الطابور</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            كل حدث يُكتب هنا أولاً، ثم يُرسل بالتوقيع. الفشل يُعاد بتباعد متضاعف حتى {config?.maxAttempts ?? 6} محاولات ثم يُعلن ميتاً.
          </span>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 text-[12px] md:grid-cols-5">
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">في الطابور</p>
            <p className="text-lg font-semibold">{stats?.pending ?? '—'}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">مستحق الآن</p>
            <p className="text-lg font-semibold">{stats?.dueNow ?? '—'}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">وصل</p>
            <p className="text-lg font-semibold">{stats?.delivered ?? '—'}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">ميت</p>
            <p className="text-lg font-semibold">{stats?.dead ?? '—'}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">أقدم منتظر</p>
            <p className="text-[12px] font-medium">{when(stats?.oldestPendingAt)}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>أفعال حقيقية</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">كل زر هنا يكتب في القاعدة ويتكلم مع الـCRM فعلاً</span>
        </CardHeader>
        <CardContent>
          <CrmActions />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>آخر {deliveries.length} محاولة من عندنا</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">النوع</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium">المحاولات</th>
                <th className="px-4 py-2 font-medium">سجل الـCRM</th>
                <th className="px-4 py-2 font-medium">آخر خطأ</th>
                <th className="px-4 py-2 font-medium">أُنشئ</th>
                <th className="px-4 py-2 font-medium">وصل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {deliveries.map(row => (
                <tr key={row.id}>
                  <td className="px-4 py-2">{TYPE_LABEL[row.type] || row.type}</td>
                  <td className="px-4 py-2">
                    <Badge tone={tone(row.status)}>{statusLabel(row.status)}</Badge>
                  </td>
                  <td className="px-4 py-2">{row.attempts}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {row.crmRefId ? `${row.crmRefType} / ${row.crmRefId.slice(0, 8)}…` : '—'}
                  </td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{row.lastError || '—'}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{when(row.createdAt)}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{when(row.deliveredAt)}</td>
                </tr>
              ))}
              {deliveries.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-4 text-center text-[11px] text-[color:var(--color-muted)]">
                    لا محاولات بعد.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>ما يقوله الـCRM عن نفسه</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            قراءة مباشرة من /api/integrations/raqeem/events عند الـCRM، لا من ذاكرتنا
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {remote && !remote.ok && (
            <p className="px-4 py-3 text-[11px] text-[color:var(--color-muted)]">تعذّرت القراءة: {remote.error}</p>
          )}
          {remote?.ok && (
            <table className="w-full min-w-[640px] text-right text-[12px]">
              <thead className="text-[11px] text-[color:var(--color-muted)]">
                <tr className="border-b border-[color:var(--color-line)]">
                  <th className="px-4 py-2 font-medium">النوع</th>
                  <th className="px-4 py-2 font-medium">الحالة</th>
                  <th className="px-4 py-2 font-medium">السجل الذي أنشأه</th>
                  <th className="px-4 py-2 font-medium">استُقبل</th>
                  <th className="px-4 py-2 font-medium">عولج</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--color-line)]">
                {(remote.body?.events || []).map((event: any) => (
                  <tr key={event.eventId}>
                    <td className="px-4 py-2">{TYPE_LABEL[event.type] || event.type}</td>
                    <td className="px-4 py-2">
                      <Badge tone={tone(event.status)}>{statusLabel(event.status)}</Badge>
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {event.refId ? `${event.refType} / ${String(event.refId).slice(0, 8)}…` : '—'}
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{when(event.receivedAt)}</td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{when(event.processedAt)}</td>
                  </tr>
                ))}
                {(remote.body?.events || []).length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-4 text-center text-[11px] text-[color:var(--color-muted)]">
                      الـCRM لم يستقبل شيئاً بعد. المجموع: {remote.body?.counts?.total ?? 0}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>قائمة الأحداث المتعاقد عليها</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-1 text-[11px] text-[color:var(--color-muted)] md:grid-cols-2">
          <p>lead.created — عميل محتمل جديد: ينشئ عميلاً ومحادثة ورسالة أولى في الـCRM.</p>
          <p>lead.updated — تحديث بيانات عميل محتمل موجود (يملأ الناقص فقط).</p>
          <p>conversation.started — بدء محادثة على عميل قائم.</p>
          <p>message.received — رسالة واردة تُسجَّل في نفس محادثة العميل.</p>
          <p>booking.created — حجز جديد مربوط بالعميل.</p>
          <p>كل حدث يحمل معرّفاً واحداً؛ إعادة إرساله تُجاب «مكرر» ولا تُطبَّق مرتين.</p>
        </CardContent>
      </Card>
    </div>
  );
}
