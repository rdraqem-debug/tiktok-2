import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SegmentBuilder } from '@/components/segment-builder';
import { api, activeAccount } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function NewSegmentPage() {
  const account = await activeAccount();
  const fields = (await api.segmentFields())?.fields ?? [];
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">شريحة جديدة</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          كل قاعدة على حقل نعرفه من بياناتك. المعاينة لا تحفظ شيئًا: تعرض العدد ومن يطابق ولماذا.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>التعريف</CardTitle>
        </CardHeader>
        <CardContent>
          {fields.length === 0 ? (
            <p className="text-[12px]">تعذّر تحميل الحقول من الخادم.</p>
          ) : (
            <SegmentBuilder fields={fields} account={account.id} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
