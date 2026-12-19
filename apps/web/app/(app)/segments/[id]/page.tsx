import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SegmentActions } from '@/components/segment-actions';
import { api, activeAccount } from '@/lib/api';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

const OP_LABEL: Record<string, string> = { gte: '≥', lte: '≤', eq: '=', ne: '≠' };

export default async function SegmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const account = await activeAccount();
  const { id } = await params;
  const segment = await api.segment(id);
  if (!segment) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>الشريحة غير موجودة</CardTitle>
        </CardHeader>
        <CardContent className="text-[12px]">
          <a href="/segments" className="underline-offset-2 hover:underline">
            رجوع إلى الشرائح
          </a>
        </CardContent>
      </Card>
    );
  }
  const members = (await api.segmentMembers(id)) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold">{segment.name}</h1>
          <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
            {segment.description ?? 'بلا وصف'} · الأعضاء {segment.memberCount ?? 0} ·{' '}
            {segment.computedAt ? `حُسبت ${new Date(segment.computedAt).toLocaleString('ar')}` : 'لم تُحسب بعد'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {segment.lastError ? <Badge tone="rejected">تعذّر الحساب</Badge> : segment.stale ? <Badge tone="pending">تحتاج حسابًا</Badge> : <Badge tone="approved">محسوبة</Badge>}
          <SegmentActions account={account.id} segmentId={segment.id} />
        </div>
      </div>

      {segment.lastError ? (
        <Card>
          <CardHeader>
            <CardTitle>آخر حساب فشل</CardTitle>
          </CardHeader>
          <CardContent className="text-[12px]">
            <p className="text-[color:var(--color-danger)]">{segment.lastError}</p>
            <p className="mt-1 text-[11px] text-[color:var(--color-muted)]">
              الأعضاء السابقون باقون كما هم، ولا تُرسل حملة على أعضاء من تعريف أقدم.
            </p>
          </CardContent>
        </Card>
      ) : null}

      {typeof segment.unresolvedBookings === 'number' && segment.unresolvedBookings > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>حجوزات بمرجع لا يطابق أحدًا: {segment.unresolvedBookings}</CardTitle>
          </CardHeader>
          <CardContent className="text-[12px]">
            <p>
              مرجع هذه الحجوزات لا هو رقم جوال ولا عنوان معروف في النظام، فلا يمكن أن تدخل شريحة. تُعدّ هنا بدل أن تغيب
              بصمت عن العدد.
            </p>
          </CardContent>
        </Card>
      ) : null}

      {segment.approvedPins && segment.approvedPins.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>الحملات المعتمدة على هذه الشريحة</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full min-w-[720px] text-right text-[12px]">
              <thead className="text-[11px] text-[color:var(--color-muted)]">
                <tr className="border-b border-[color:var(--color-line)]">
                  <th className="px-4 py-2 font-medium">الحملة</th>
                  <th className="px-4 py-2 font-medium">العدد الذي اعتُمد</th>
                  <th className="px-4 py-2 font-medium">العدد الآن</th>
                  <th className="px-4 py-2 font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {segment.approvedPins.map((pin) => (
                  <tr key={pin.campaignId} className="border-b border-[color:var(--color-line)] last:border-0">
                    <td className="px-4 py-2">
                      <a href={`/email/${pin.campaignId}`} className="underline-offset-2 hover:underline">
                        {pin.name}
                      </a>
                      <div className="text-[10px] text-[color:var(--color-muted)]">{statusLabel(pin.status)}</div>
                    </td>
                    <td className="px-4 py-2">{pin.approvedCount ?? '—'}</td>
                    <td className="px-4 py-2">{segment.memberCount ?? 0}</td>
                    <td className="px-4 py-2 text-[11px]">
                      {pin.matchesNow ? (
                        <span>مطابق لما اعتُمد</span>
                      ) : pin.grownBy !== null && pin.grownBy > 0 ? (
                        <span className="text-[color:var(--color-danger)]">
                          زاد {pin.grownBy} بعد الاعتماد: الإرسال يُرفض بـ segment_membership_changed
                        </span>
                      ) : (
                        <span className="text-[color:var(--color-muted)]">
                          الأعضاء تغيّروا بعد الاعتماد: يحتاج اعتمادًا جديدًا
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>التعريف ({segment.definition.all.length} قاعدة)</CardTitle>
        </CardHeader>
        <CardContent className="text-[12px]">
          <ul className="flex flex-col gap-1">
            {segment.definition.all.map((rule, index) => (
              <li key={index}>
                {rule.field} {OP_LABEL[rule.op] ?? rule.op} {String(rule.value ?? '')}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[10px] text-[color:var(--color-muted)]">
            بصمة التعريف {segment.definitionHash.slice(0, 12)}… · بصمة الأعضاء {(segment.membershipHash ?? '—').slice(0, 12)}…
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>الأعضاء ({members.length})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {members.length === 0 ? (
            <p className="px-4 py-3 text-[12px] text-[color:var(--color-muted)]">
              لا أعضاء. إما أن الشريحة لم تُحسب بعد، أو أن قواعدها لا تطابق أحدًا الآن.
            </p>
          ) : (
            <table className="w-full min-w-[860px] text-right text-[12px]">
              <thead className="text-[11px] text-[color:var(--color-muted)]">
                <tr className="border-b border-[color:var(--color-line)]">
                  <th className="px-4 py-2 font-medium">جهة الاتصال</th>
                  <th className="px-4 py-2 font-medium">البريد</th>
                  <th className="px-4 py-2 font-medium">الموافقة</th>
                  <th className="px-4 py-2 font-medium">الدرجة</th>
                  <th className="px-4 py-2 font-medium">لماذا هنا</th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.contactKey} className="border-b border-[color:var(--color-line)] last:border-0">
                    <td className="px-4 py-2">{member.contactKey}</td>
                    <td className="px-4 py-2 text-[11px]">{member.email ?? '—'}</td>
                    <td className="px-4 py-2 text-[11px]">
                      {member.emailConsent === 'opted_in' ? 'موافق' : member.emailConsent === 'opted_out' ? 'رافض' : 'غير معروف'}
                    </td>
                    <td className="px-4 py-2">{member.score ?? '—'}</td>
                    <td className="px-4 py-2 text-[10px] text-[color:var(--color-muted)]">
                      {member.matched
                        .map((match) => `${String(match.label ?? match.field)} ${OP_LABEL[String(match.op)] ?? String(match.op)} ${String(match.value)} (${String(match.actual)})`)
                        .join(' · ') || '—'}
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
