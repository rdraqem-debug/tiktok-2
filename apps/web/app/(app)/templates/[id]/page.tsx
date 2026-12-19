import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TemplateActions } from '@/components/template-actions';
import { TemplateEditor } from '@/components/template-editor';
import { activeAccount, api } from '@/lib/api';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, { label: string; tone: 'approved' | 'pending' | 'neutral' | 'rejected' }> = {
  draft: { label: 'مسودة', tone: 'neutral' },
  pending_approval: { label: 'بانتظار الموافقة', tone: 'pending' },
  approved: { label: 'معتمد', tone: 'approved' },
  rejected: { label: 'مرفوض', tone: 'rejected' },
  archived: { label: 'مؤرشف', tone: 'neutral' },
};

const CHANNEL: Record<string, string> = { whatsapp: 'واتساب', email: 'بريد', sms: 'SMS' };

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const account = await activeAccount();
  const { id } = await params;
  const template = await api.template(id);
  if (!template) {
    return (
      <div className="flex flex-col gap-2">
        <h1 className="text-base font-semibold">القالب غير موجود</h1>
        <p className="text-[11px] text-[color:var(--color-muted)]">تحقق من الرابط أو ارجع إلى المكتبة.</p>
        <a href="/templates" className="text-[11px] text-[color:var(--color-accent)]">
          رجوع للمكتبة
        </a>
      </div>
    );
  }
  const status = STATUS[template.status] ?? { label: template.status, tone: 'neutral' as const };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-base font-semibold">{template.nameAr}</h1>
        <Badge tone={status.tone}>{status.label}</Badge>
        <span className="text-[11px] text-[color:var(--color-muted)]" dir="ltr">
          {CHANNEL[template.channel] ?? template.channel} · {template.slug} · v{template.version}
        </span>
        <a href="/templates" className="ms-auto text-[11px] text-[color:var(--color-muted)]">
          رجوع للمكتبة
        </a>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>الاعتماد</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <p className="text-[11px] text-[color:var(--color-muted)]">
            كتبه {template.createdBy}
            {template.approvedBy ? ` · اعتمده ${template.approvedBy}` : ''}
            {template.approvedAt ? ` · ${template.approvedAt.replace('T', ' ').slice(0, 16)}` : ''}
          </p>
          {template.rejectionReason ? (
            <p className="text-[11px] text-[color:var(--color-danger)]">سبب الرفض: {template.rejectionReason}</p>
          ) : null}
          <TemplateActions
            accountId={account.id}
            templateId={template.id}
            status={template.status}
            createdBy={template.createdBy}
            approvedBy={template.approvedBy}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>المحتوى</CardTitle>
        </CardHeader>
        <CardContent>
          <TemplateEditor accountId={account.id} template={template} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>الإصدارات ({template.versions.length})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الإصدار</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium">كتبه</th>
                <th className="px-4 py-2 font-medium">اعتمده</th>
                <th className="px-4 py-2 font-medium">أُنشئ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {template.versions.map((version) => (
                <tr key={version.id}>
                  <td className="px-4 py-2" dir="ltr">
                    <a href={`/templates/${version.id}`} className="hover:text-[color:var(--color-accent)]">
                      v{version.version}
                    </a>
                  </td>
                  <td className="px-4 py-2 text-[11px]">{statusLabel(version.status)}</td>
                  <td className="px-4 py-2 text-[11px]">{version.createdBy}</td>
                  <td className="px-4 py-2 text-[11px]">{version.approvedBy ?? '—'}</td>
                  <td className="px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {version.createdAt.replace('T', ' ').slice(0, 16)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
