import { ActionButton } from '@/components/actions';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import Link from 'next/link';
import { activeAccount, api } from '@/lib/api';
import type { ChangeRequestStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

const tone: Record<ChangeRequestStatus, 'pending' | 'approved' | 'rejected' | 'executed' | 'failed' | 'neutral'> = {
  pending: 'pending',
  approved: 'approved',
  rejected: 'rejected',
  executing: 'executed',
  executed: 'executed',
  failed: 'failed',
  canceled: 'neutral',
};

const label: Record<ChangeRequestStatus, string> = {
  pending: 'بانتظار الموافقة',
  approved: 'معتمد',
  rejected: 'مرفوض',
  executing: 'قيد التنفيذ',
  executed: 'منفَّذ',
  failed: 'فشل',
  canceled: 'ملغي',
};

const failureLabel: Record<string, string> = {
  phase_one_read_only: 'رُفض التنفيذ عمدًا: النظام في المرحلة الأولى للقراءة فقط ولا يكتب على تيك توك',
  worker_permission_denied: 'رُفض التنفيذ: هوية المنفِّذ لا تملك صلاحية التنفيذ',
};

const sourceLabel = { human: 'إنسان', rule: 'قاعدة', agent: 'وكيل' } as const;

export default async function ApprovalsPage({
  searchParams,
}: {
  searchParams?: Promise<{ all?: string }>;
}) {
  const account = await activeAccount();
  // The queue is what still needs a decision. Everything else is history and
  // stays one click away instead of pushing the live requests down the page.
  const params = (await searchParams) ?? {};
  const showAll = params.all === '1';
  const requests = (await api.changeRequests(account.id, showAll ? undefined : 'pending')) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>قائمة الموافقات ({requests.length})</CardTitle>
          <span className="flex items-center gap-3 text-[11px] text-[color:var(--color-muted)]">
            مالك الحساب يوافق على طلبه. أي شخص آخر لا يوافق على طلبه — الموافقة تحتاج شخصًا آخر
            <Link
              href={showAll ? '/approvals' : '/approvals?all=1'}
              className="text-[color:var(--color-accent)] hover:underline"
            >
              {showAll ? 'إخفاء المنتهي' : 'إظهار المنتهي'}
            </Link>
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">الإجراء</th>
                <th className="px-4 py-2 font-medium">الهدف</th>
                <th className="px-4 py-2 font-medium">المصدر</th>
                <th className="px-4 py-2 font-medium">السبب</th>
                <th className="px-4 py-2 font-medium">الأثر المتوقع</th>
                <th className="px-4 py-2 font-medium">الحالة</th>
                <th className="px-4 py-2 font-medium" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {requests.map((request) => (
                <tr key={request.id} className="align-top hover:bg-[color:var(--color-surface-2)]">
                  <td className="px-4 py-2 font-medium">{request.action}</td>
                  <td className="px-4 py-2 text-[color:var(--color-muted)]">{request.targetId ?? request.targetType}</td>
                  <td className="px-4 py-2 text-[color:var(--color-muted)]">{sourceLabel[request.source]}</td>
                  <td className="max-w-[280px] px-4 py-2">{request.reason}</td>
                  <td className="tabular px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
                    {Object.entries(request.expectedImpact ?? {})
                      .map(([key, value]) => `${key}: ${String(value)}`)
                      .join(' · ') || '—'}
                  </td>
                  <td className="px-4 py-2">
                    <Badge tone={tone[request.status]}>{label[request.status]}</Badge>
                    {request.status === 'failed' && request.failureReason ? (
                      <p className="mt-1 max-w-[220px] text-[11px] text-[color:var(--color-muted)]">
                        {failureLabel[request.failureReason] ?? 'رُفض التنفيذ؛ التفاصيل في سجل التدقيق'}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-2">
                    {request.status === 'pending' ? (
                      <div className="flex gap-2">
                        <ActionButton
                          label="موافقة"
                          path={`/accounts/${account.id}/change-requests/${request.id}/approve`}
                          body={{ note: 'موافق من لوحة الموافقات' }}
                          confirmText="تأكيد الموافقة على الطلب؟"
                        />
                        <ActionButton
                          label="رفض"
                          variant="outline"
                          path={`/accounts/${account.id}/change-requests/${request.id}/reject`}
                          body={{ note: 'مرفوض من لوحة الموافقات' }}
                        />
                      </div>
                    ) : (
                      <span className="text-[11px] text-[color:var(--color-muted)]">{request.decidedBy ?? '—'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {requests.length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا توجد طلبات.</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
