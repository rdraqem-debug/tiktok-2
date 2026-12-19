import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AddressImportForm } from '@/components/address-import-form';
import { activeAccount, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function SmsImportPage() {
  const account = await activeAccount();
  const batches = (await api.importBatches('sms')) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">إضافة أرقام SMS يدويًا</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          قناة SMS تحتاج أرقامًا، والنظام لا يحمل أي رقم حتى الآن. هنا تُضاف دفعة واحدة بصيغة E.164، ومع كل رقم سطر موافقة
          مصدره الاستيراد ومرجعه رقم الدفعة، بعد إقرار صريح منك. لا موافقة، لا رقم.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>الدفعة</CardTitle>
        </CardHeader>
        <CardContent>
          <AddressImportForm accountId={account.id} initialChannel="sms" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>الدفعات السابقة ({batches.length})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الدفعة</th>
                <th className="px-4 py-2 font-medium">أقرّها</th>
                <th className="px-4 py-2 font-medium">التاريخ</th>
                <th className="px-4 py-2 font-medium">أُضيف</th>
                <th className="px-4 py-2 font-medium">مكرر</th>
                <th className="px-4 py-2 font-medium">غير صالح</th>
                <th className="px-4 py-2 font-medium">طلب إيقاف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {batches.map((batch) => (
                <tr key={batch.id}>
                  <td className="px-4 py-2 text-[11px]" dir="ltr">{batch.id}</td>
                  <td className="px-4 py-2 text-[11px]">{batch.attestedBy}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{batch.attestedAt.replace('T', ' ').slice(0, 16)}</td>
                  <td className="tabular px-4 py-2">{batch.created}</td>
                  <td className="tabular px-4 py-2">{batch.duplicates}</td>
                  <td className="tabular px-4 py-2">{batch.invalid}</td>
                  <td className="tabular px-4 py-2">{batch.skippedOptOut}</td>
                </tr>
              ))}
              {batches.length === 0 ? (
                <tr>
                  <td className="px-4 py-3 text-[12px] text-[color:var(--color-muted)]" colSpan={7}>
                    لا دفعات بعد.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
