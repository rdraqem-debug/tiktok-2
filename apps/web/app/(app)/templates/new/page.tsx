import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TemplateEditor } from '@/components/template-editor';
import { DEMO_ACCOUNT_ID } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default function NewTemplatePage() {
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
          <TemplateEditor accountId={DEMO_ACCOUNT_ID} />
        </CardContent>
      </Card>
    </div>
  );
}
