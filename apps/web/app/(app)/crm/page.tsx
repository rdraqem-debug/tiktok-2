import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { requireSession } from '../settings/crm/store';
import { readCrmContacts, type CrmRead } from './contacts';

export const dynamic = 'force-dynamic';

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

function stageTone(stage: string): 'approved' | 'rejected' | 'neutral' {
  if (stage === 'won') return 'approved';
  if (stage === 'lost') return 'rejected';
  return 'neutral';
}

export default async function CrmContactsPage() {
  await requireSession();
  const crm: CrmRead = await readCrmContacts();

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>عملاء الـCRM</CardTitle>
          <Badge tone={crm.configured && !crm.error ? 'approved' : 'rejected'}>
            {crm.configured && !crm.error ? 'قراءة فقط — متصلة' : 'غير متصلة'}
          </Badge>
        </CardHeader>
        <CardContent className="grid gap-3 text-[12px] md:grid-cols-3">
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">عدد العملاء</p>
            <p className="text-2xl font-semibold">{crm.configured && !crm.error ? crm.total : '—'}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">آخر قراءة</p>
            <p className="text-[12px]">{when(crm.readAt)}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">المصدر</p>
            <p className="text-[12px]">قاعدة almawakib_crm — قراءة فقط، ولا كتابة من البوابة</p>
          </div>
          {crm.error ? (
            <p className="md:col-span-3 text-[12px] text-[color:var(--color-danger)]">{crm.error}</p>
          ) : null}
        </CardContent>
        {crm.configured && !crm.error ? (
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
        ) : null}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>أحدث العملاء</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            آخر 8 صفوف بحسب تاريخ الإضافة في الـCRM
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[700px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الاسم</th>
                <th className="px-4 py-2 font-medium">الجوال</th>
                <th className="px-4 py-2 font-medium">المرحلة</th>
                <th className="px-4 py-2 font-medium">المصدر</th>
                <th className="px-4 py-2 font-medium">أُضيف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {crm.newest.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[11px] text-[color:var(--color-muted)]">
                    {crm.configured && !crm.error ? 'لا صفوف في الـCRM' : 'لا تُعرض أرقام قبل ضبط قراءة الـCRM'}
                  </td>
                </tr>
              ) : (
                crm.newest.map((contact) => (
                  <tr key={contact.id}>
                    <td className="px-4 py-2">{contact.name}</td>
                    <td className="px-4 py-2 text-[11px]" dir="ltr">
                      {contact.phone}
                    </td>
                    <td className="px-4 py-2">
                      <Badge tone={stageTone(contact.stage)}>{STAGE_LABEL[contact.stage] ?? contact.stage}</Badge>
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                      {SOURCE_LABEL[contact.source] ?? contact.source}
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{when(contact.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
        <CardContent className="border-t border-[color:var(--color-line)] py-3">
          <p className="text-[11px] text-[color:var(--color-muted)]">
            كل صف هنا مقروء من الـCRM كما هو، بلا نسخ ولا مزامنة. التعديل يبقى في الـCRM نفسه.
          </p>
          {crm.phonesMasked ? (
            <p className="mt-1 text-[11px] text-[color:var(--color-warn)]">
              أرقام الجوال مقنّعة. عرض الرقم كاملاً يحتاج صلاحية crm.pii.read على هذا الحساب.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
