import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConnectionActions } from '@/components/connection-actions';
import { api, activeAccount } from '@/lib/api';

export const dynamic = 'force-dynamic';

const TONE: Record<string, 'approved' | 'pending' | 'rejected' | 'neutral'> = {
  connected: 'approved',
  pending: 'pending',
  read_only: 'pending',
  degraded: 'rejected',
  revoked: 'rejected',
  error: 'rejected',
  unconfigured: 'neutral',
};

const LABEL: Record<string, string> = {
  connected: 'مربوط',
  pending: 'بانتظار التحقق',
  read_only: 'قراءة فقط',
  degraded: 'متعثر',
  revoked: 'انتهت الصلاحية',
  error: 'خطأ',
  unconfigured: 'غير مربوط',
};

export default async function ConnectionsPage() {
  const account = await activeAccount();
  const connections = (await api.connections()) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold">الاتصالات</h1>
        <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
          الحساب ما يبقاش «مربوط» إلا بعد ما قراءة حقيقية من المنصة تنجح، والفحص اللي أثبتها محفوظ بتاريخه.
          الصفحة بتعرض كل المنصات، حتى اللي مش مربوطة، وبتقول سببها بكلام بدل ما تخفي الرقم.
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {connections.map((connection) => (
          <Card key={connection.platform}>
            <CardHeader>
              <CardTitle>{connection.platform}</CardTitle>
              <Badge tone={TONE[connection.status] ?? 'neutral'}>{LABEL[connection.status] ?? "حالة غير معروفة"}</Badge>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-[12px]">
              <p className="text-[11px] text-[color:var(--color-muted)]">
                قراءة: {connection.capabilityRead ? 'نعم' : 'لا'} · كتابة: {connection.capabilityWrite ? 'نعم' : 'لا'}
                {connection.lastVerifiedAt ? ` · آخر تحقق ${new Date(connection.lastVerifiedAt).toLocaleString('ar')}` : ' · لم يُفحص بعد'}
              </p>
              {connection.message ? <p className="text-[11px]">{connection.message}</p> : null}
              <div className="flex items-center gap-2">
                <ConnectionActions account={account.id} platform={connection.platform} status={connection.status} />
                <a href={`/connections/${connection.platform}`} className="text-[11px] text-[color:var(--color-muted)]">التفاصيل</a>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
