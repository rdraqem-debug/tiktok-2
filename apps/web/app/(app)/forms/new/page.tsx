import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FormBuilder } from '@/components/form-builder';
import { DEMO_ACCOUNT_ID } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default function NewFormPage() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">نموذج جديد</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          الجوال مطلوب دائمًا، والبريد اختياري. صندوق الموافقة يبدأ فارغًا، وإن لم يُحدَّد لا تُكتب موافقة أصلًا.
        </p>
      </div>
      <Card>
        <CardHeader><CardTitle>التعريف</CardTitle></CardHeader>
        <CardContent><FormBuilder account={DEMO_ACCOUNT_ID} /></CardContent>
      </Card>
    </div>
  );
}
