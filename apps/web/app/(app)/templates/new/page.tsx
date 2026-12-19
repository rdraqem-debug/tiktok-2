import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TemplateEditor } from '@/components/template-editor';
import { activeAccount } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function NewTemplatePage() {
  const account = await activeAccount();
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">قالب جديد</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          اختر القناة أولاً: هي التي تغيّر الحقول. بعد الحفظ يُرسل القالب للموافقة من صفحته.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>بيانات القالب</CardTitle>
        </CardHeader>
        <CardContent>
          <TemplateEditor accountId={account.id} />
        </CardContent>
      </Card>
    </div>
  );
}
