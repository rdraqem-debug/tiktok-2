import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { CrmRead } from '@/app/(app)/crm/contacts';

/**
 * His own business, from the CRM, on top of the seeded ad figures.
 *
 * Everything here is a row the CRM already holds; the portal reads it through a
 * SELECT-only connection and writes nothing back. When that read is unavailable
 * the block says so and the rest of the page keeps working: an unreachable CRM
 * must never take the page down.
 */
const STAGE_LABEL: Record<string, string> = {
  new: 'جديد',
  contacted: 'تم التواصل',
  qualified: 'مؤهل',
  proposal: 'عرض سعر',
  won: 'تم البيع',
  lost: 'مفقود',
};

const SOURCE_LABEL: Record<string, string> = {
  'sheet:holidays': 'شيت العطلات',
  'sheet:daily-leads': 'شيت الليدز اليومية',
  'sheet:visa': 'شيت التأشيرات',
  'sheet:kiyan': 'شيت كيان',
  whatsapp: 'واتساب',
  tiktok: 'تيك توك',
  direct: 'مباشر',
};

function when(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' });
}

export function RealDataBlock({ crm }: { crm: CrmRead }) {
  const live = crm.configured && !crm.error;

  return (
    <Card className="border-2 border-[color:var(--color-accent)]">
      <CardHeader>
        <CardTitle>بياناتك الحقيقية — عملاء الـCRM</CardTitle>
        <Badge tone={live ? 'approved' : 'rejected'}>{live ? 'متصلة — قراءة فقط' : 'غير متصلة'}</Badge>
      </CardHeader>

      {live ? (
        <>
          <CardContent className="grid gap-3 text-[12px] sm:grid-cols-3">
            <div>
              <p className="text-[11px] text-[color:var(--color-muted)]">إجمالي العملاء</p>
              <p className="tabular text-2xl font-semibold">{crm.total}</p>
            </div>
            <div>
              <p className="text-[11px] text-[color:var(--color-muted)]">أُضيفوا في آخر 7 أيام</p>
              <p className="tabular text-2xl font-semibold">{crm.last7}</p>
            </div>
            <div>
              <p className="text-[11px] text-[color:var(--color-muted)]">آخر قراءة من الـCRM</p>
              <p className="text-[12px]">{when(crm.readAt)}</p>
            </div>
          </CardContent>

          <CardContent className="flex flex-wrap gap-2 border-t border-[color:var(--color-line)] py-3">
            {crm.stages.map((row) => (
              <span
                key={row.stage}
                className="rounded-full border border-[color:var(--color-line)] px-3 py-1 text-[11px] text-[color:var(--color-muted)]"
              >
                {STAGE_LABEL[row.stage] ?? row.stage}
                <span className="ms-1 font-semibold text-[color:var(--color-ink)]">{row.count}</span>
              </span>
            ))}
          </CardContent>

          <CardContent className="overflow-x-auto border-t border-[color:var(--color-line)] p-0">
            <table className="w-full min-w-[520px] text-right text-[12px]">
              <thead className="text-[11px] text-[color:var(--color-muted)]">
                <tr className="border-b border-[color:var(--color-line)]">
                  <th className="px-4 py-2 font-medium">أحدث ثلاثة</th>
                  <th className="px-4 py-2 font-medium">المرحلة</th>
                  <th className="px-4 py-2 font-medium">المصدر</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--color-line)]">
                {crm.newest.slice(0, 3).map((contact) => (
                  <tr key={contact.id}>
                    <td className="px-4 py-2">
                      {contact.name.trim() === contact.phone.trim() ? (
                        <span dir="ltr">{contact.phone}</span>
                      ) : (
                        <>
                          {contact.name}
                          <span className="ms-2 text-[11px] text-[color:var(--color-muted)]" dir="ltr">
                            {contact.phone}
                          </span>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <Badge tone={contact.stage === 'won' ? 'approved' : contact.stage === 'lost' ? 'rejected' : 'neutral'}>
                        {STAGE_LABEL[contact.stage] ?? contact.stage}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {SOURCE_LABEL[contact.source] ?? contact.source}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </>
      ) : (
        <CardContent>
          <p className="text-[12px] text-[color:var(--color-muted)]">
            غير متصلة — تعذّرت قراءة قاعدة الـCRM الآن
            {crm.error ? ` (${crm.error})` : ''}. بقية الصفحة تعمل كما هي، ولا يُعرض رقم مكانها.
          </p>
        </CardContent>
      )}

      <CardContent className="border-t border-[color:var(--color-line)] py-3">
        <p className="text-[11px] text-[color:var(--color-muted)]">
          أرقام الإعلانات أسفل هذه البطاقة مزروعة للتجربة، وتحتاج ربط حساب تيك توك لتكون حقيقية.
        </p>
        {live && crm.phonesMasked ? (
          <p className="mt-1 text-[11px] text-[color:var(--color-warn)]">
            أرقام الجوال مقنّعة. عرض الرقم كاملاً يحتاج صلاحية crm.pii.read على هذا الحساب.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
