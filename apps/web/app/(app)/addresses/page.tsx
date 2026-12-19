import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AddressConfirm } from '@/components/address-confirm';
import { api, activeAccount } from '@/lib/api';

export const dynamic = 'force-dynamic';

const SOURCE_LABEL: Record<string, string> = {
  operator_attestation: 'موثّق بإقرار المشغّل',
  double_opt_in: 'موثّق بتأكيد صاحبه',
  inbound_message: 'مؤكَّد بردّ على واتساب',
};

export default async function AddressesPage() {
  const account = await activeAccount();
  const addresses = (await api.emailAddresses()) ?? [];
  const verified = addresses.filter((row) => row.verified).length;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">عناوين البريد</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          البريد التسويقي لا يخرج إلا لعنوان موثّق. «موثّق بإقرار المشغّل» يعني أن المشغّل أقرّ بالعنوان عند الاستيراد، و«موثّق
          بتأكيد صاحبه» يعني أن صاحب العنوان ضغط رابط التأكيد. «موافقة من نموذج — غير مؤكدة» لا تكفي حتى يُؤكَّد.
        </p>
      </div>
      <div className="flex items-center gap-2 text-[11px] text-[color:var(--color-muted)]">
        <span>العناوين: {addresses.length}</span>
        <span>·</span>
        <span>موثّق: {verified}</span>
        <span>·</span>
        <span>غير موثّق: {addresses.length - verified}</span>
      </div>
      <Card>
        <CardHeader><CardTitle>القائمة ({addresses.length})</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {addresses.length === 0 ? (
            <p className="px-4 py-3 text-[12px] text-[color:var(--color-muted)]">لا عناوين بريد بعد.</p>
          ) : (
            <table className="w-full min-w-[820px] text-right text-[12px]">
              <thead className="text-[11px] text-[color:var(--color-muted)]">
                <tr className="border-b border-[color:var(--color-line)]">
                  <th className="px-4 py-2 font-medium">العنوان</th>
                  <th className="px-4 py-2 font-medium">الحالة</th>
                  <th className="px-4 py-2 font-medium">كيف تُوثّق</th>
                  <th className="px-4 py-2 font-medium">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {addresses.map((row) => (
                  <tr key={row.address} className="border-b border-[color:var(--color-line)] last:border-0">
                    <td className="px-4 py-2 text-[11px]">{row.address}</td>
                    <td className="px-4 py-2">
                      {row.verified ? <Badge tone="approved">موثّق</Badge> : <Badge tone="pending">غير موثّق</Badge>}
                    </td>
                    <td className="px-4 py-2 text-[11px]">
                      {row.verified ? (SOURCE_LABEL[row.verifiedSource ?? ''] ?? row.verifiedSource ?? 'موثّق') : 'موافقة من نموذج — غير مؤكدة'}
                    </td>
                    <td className="px-4 py-2">
                      <AddressConfirm account={account.id} address={row.address} verified={row.verified} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
