import { DepositForm } from '@/components/actions';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { MetricChart } from '@/components/metric-chart';
import { activeAccount, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function WalletPage() {
  const account = await activeAccount();
  const wallet = await api.wallet();

  if (!wallet) {
    return (
      <Card>
        <CardContent>
          <p className="text-[12px] text-[color:var(--color-muted)]">لا توجد محفظة لهذا الحساب.</p>
        </CardContent>
      </Card>
    );
  }

  const balance = Number(wallet.wallet.balance);
  const low = balance <= Number(wallet.wallet.lowBalanceThreshold);

  return (
    <div className="flex flex-col gap-4">
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { title: 'الرصيد الحالي', value: `${balance.toLocaleString()} ر.س` },
          { title: 'متوسط الإنفاق اليومي', value: `${wallet.dailyBurn.toLocaleString()} ر.س` },
          { title: 'أيام حتى الصفر', value: wallet.daysToZero === null ? '—' : String(wallet.daysToZero) },
          { title: 'تاريخ الوصول للصفر', value: wallet.projectedZeroDate ?? '—' },
        ].map((kpi) => (
          <Card key={kpi.title}>
            <CardContent>
              <p className="text-[11px] text-[color:var(--color-muted)]">{kpi.title}</p>
              <p className="tabular mt-1 text-xl font-semibold">{kpi.value}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      {low ? (
        <div className="rounded-[13px] border border-[color:var(--color-warn)]/40 bg-[#2a2113] p-3 text-[12px] text-[color:var(--color-warn)]">
          الرصيد أقل من الحد الأدنى ({Number(wallet.wallet.lowBalanceThreshold).toLocaleString()} ر.س). الرصيد محفظة داخلية
          تُموَّل منك ومن عملائك، وليست رصيدًا إعلانيًا مجانيًا ولا يمكن سحبه نقدًا من تيك توك.
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>الإنفاق اليومي مقابل الرصيد</CardTitle>
          </CardHeader>
          <CardContent>
            <MetricChart
              title="الإنفاق اليومي"
              points={wallet.series.map((point) => ({ label: point.day.slice(5), value: point.spend }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>طلب شحن</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-[11px] text-[color:var(--color-muted)]">
              الشحن لا يخصم ولا يضيف رصيدًا فورًا: يُنشئ طلب تغيير، وبعد الموافقة يُكتب قيد في السجل.
            </p>
            <DepositForm accountId={account.id} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>سجل الحركات ({wallet.ledger.length})</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">كل قيد يحمل الرصيد بعده</span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[720px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">التاريخ</th>
                <th className="px-4 py-2 font-medium">النوع</th>
                <th className="px-4 py-2 font-medium">المبلغ</th>
                <th className="px-4 py-2 font-medium">الرصيد بعد</th>
                <th className="px-4 py-2 font-medium">المرجع</th>
                <th className="px-4 py-2 font-medium">البيان</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {wallet.ledger.map((entry) => (
                <tr key={entry.id}>
                  <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {new Date(entry.createdAt).toISOString().slice(0, 10)}
                  </td>
                  <td className="px-4 py-2">{entry.kind === 'deposit' ? 'شحن' : entry.kind === 'spend' ? 'إنفاق' : entry.kind}</td>
                  <td className={`tabular px-4 py-2 ${Number(entry.amount) < 0 ? 'text-[color:var(--color-danger)]' : 'text-[color:var(--color-ok)]'}`}>
                    {Number(entry.amount).toLocaleString()}
                  </td>
                  <td className="tabular px-4 py-2">{Number(entry.balanceAfter).toLocaleString()}</td>
                  <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{entry.reference ?? '—'}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">{entry.note ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
