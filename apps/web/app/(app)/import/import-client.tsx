'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAccountId } from '@/components/account-provider';

interface Preview {
  filename: string;
  grain: 'campaign' | 'ad_group';
  recognised: Array<{ header: string; field: string }>;
  ignored: string[];
  missing: string[];
  currency: string | null;
  totalRows: number;
  accepted: number;
  rejected: Array<{ line: number; reason: string }>;
  rows: Array<{
    line: number;
    day: string;
    campaignId: string;
    campaignName: string;
    adGroupName: string | null;
    spend: number;
    metrics: Record<string, number>;
  }>;
}

interface Result {
  batchId: string;
  grain: 'campaign' | 'ad_group';
  adGroupsCreated: number;
  rowsTotal: number;
  rowsImported: number;
  rowsRejected: number;
  campaignsCreated: number;
  campaignsUpdated: number;
  metricsWritten: number;
  days: number;
  currency: string | null;
}

const panel =
  'rounded-[9px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)]';

/**
 * What the file's level means for the write, said once and plainly: a campaign
 * file writes one row per campaign-day, an ad-group file writes its groups and
 * sums them into campaign rows. The level is read from the header line, so it
 * is shown before anything is committed.
 */
function GrainNote({ grain }: { grain: 'campaign' | 'ad_group' }) {
  if (grain === 'ad_group') {
    return (
      <span className="rounded-full bg-[color:var(--color-surface)] px-2 py-0.5 text-[10px] text-[color:var(--color-ink)]">
        المستوى: مجموعة إعلانية — تُكتب صفوف المجموعات، وتُجمع صفوف الحملة من نفس الملف
      </span>
    );
  }
  return (
    <span className="rounded-full bg-[color:var(--color-surface)] px-2 py-0.5 text-[10px] text-[color:var(--color-ink)]">
      المستوى: حملة — صف واحد لكل حملة ويوم، بلا توزيع على المجموعات
    </span>
  );
}

/** Drop a TikTok export, see exactly what will be written, then commit it. */
export function ImportClient() {
  const accountId = useAccountId();
  const router = useRouter();
  const [filename, setFilename] = useState<string | null>(null);
  const [content, setContent] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'preview' | 'commit' | null>(null);

  const read = async (file: File): Promise<void> => {
    setBusy('preview');
    setError(null);
    setPreview(null);
    setResult(null);
    try {
      const text = await file.text();
      setFilename(file.name);
      setContent(text);
      const response = await fetch(`/api/accounts/${accountId}/import/preview`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filename: file.name, content: text }),
      });
      const payload = (await response.json().catch(() => null)) as
        | (Preview & { error?: { message?: string; details?: { missing?: string[] } } })
        | null;
      if (!response.ok) {
        const missing = payload?.error?.details?.missing;
        setError(
          `${payload?.error?.message ?? `HTTP ${response.status}`}${
            missing && missing.length > 0 ? ` (${missing.join(', ')})` : ''
          }`,
        );
        return;
      }
      setPreview(payload as Preview);
    } catch {
      setError('تعذر قراءة الملف');
    } finally {
      setBusy(null);
    }
  };

  const commit = async (): Promise<void> => {
    if (!content || !filename) return;
    setBusy('commit');
    setError(null);
    try {
      const response = await fetch(`/api/accounts/${accountId}/import/commit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filename, content }),
      });
      const payload = (await response.json().catch(() => null)) as
        | (Result & { error?: { message?: string } })
        | null;
      if (!response.ok) {
        setError(payload?.error?.message ?? `HTTP ${response.status}`);
        return;
      }
      setResult(payload as Result);
      setPreview(null);
      setContent(null);
      router.refresh();
    } catch {
      setError('تعذر تنفيذ الاستيراد');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <label
        className={`${panel} flex cursor-pointer flex-col items-center justify-center gap-1 p-6 text-center`}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const file = event.dataTransfer.files?.[0];
          if (file) void read(file);
        }}
      >
        <input
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void read(file);
          }}
        />
        <span className="text-[12px] font-medium">
          {busy === 'preview' ? 'جاري قراءة الملف...' : 'أفلت ملف CSV هنا أو اضغط للاختيار'}
        </span>
        <span className="text-[11px] text-[color:var(--color-muted)]">
          تصدير TikTok Ads Manager بصيغة CSV — الأعمدة تُقرأ من سطر العناوين نفسه
        </span>
      </label>

      {error ? (
        <p className="rounded-[9px] border border-[color:var(--color-danger)] px-3 py-2 text-[11px] text-[color:var(--color-danger)]">
          {error}
        </p>
      ) : null}

      {preview ? (
        <div className={`${panel} flex flex-col gap-3 p-3`}>
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="font-medium">{preview.filename}</span>
            <GrainNote grain={preview.grain} />
            <span className="text-[color:var(--color-muted)]">صفوف: {preview.totalRows}</span>
            <span className="text-[color:var(--color-ok)]">مقبولة: {preview.accepted}</span>
            <span
              className={
                preview.rejected.length > 0
                  ? 'text-[color:var(--color-danger)]'
                  : 'text-[color:var(--color-muted)]'
              }
            >
              مرفوضة: {preview.rejected.length}
            </span>
            <span className="text-[color:var(--color-muted)]">
              العملة: {preview.currency ?? 'غير مذكورة في الملف'}
            </span>
          </div>

          <div className="flex flex-wrap gap-1 text-[10px] text-[color:var(--color-muted)]">
            {preview.recognised.map((item) => (
              <span key={item.header} className="rounded-full bg-[color:var(--color-surface)] px-2 py-0.5">
                {item.header} → {item.field}
              </span>
            ))}
            {preview.ignored.map((header) => (
              <span
                key={header}
                className="rounded-full border border-[color:var(--color-line)] px-2 py-0.5 opacity-60"
              >
                {header} (مُهمل)
              </span>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-right text-[11px]">
              <thead className="text-[10px] text-[color:var(--color-muted)]">
                <tr className="border-b border-[color:var(--color-line)]">
                  <th className="px-2 py-1 font-medium">سطر</th>
                  <th className="px-2 py-1 font-medium">اليوم</th>
                  <th className="px-2 py-1 font-medium">الحملة</th>
                  {preview.grain === 'ad_group' ? (
                    <th className="px-2 py-1 font-medium">المجموعة الإعلانية</th>
                  ) : null}
                  <th className="px-2 py-1 font-medium">المعرف</th>
                  <th className="px-2 py-1 font-medium">الإنفاق</th>
                  <th className="px-2 py-1 font-medium">ظهور</th>
                  <th className="px-2 py-1 font-medium">نقرات</th>
                  <th className="px-2 py-1 font-medium">تحويلات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--color-line)]">
                {preview.rows.map((row) => (
                  <tr key={`${row.line}-${row.campaignId}`}>
                    <td className="tabular px-2 py-1 text-[color:var(--color-muted)]">{row.line}</td>
                    <td className="tabular px-2 py-1">{row.day}</td>
                    <td className="px-2 py-1">{row.campaignName}</td>
                    {preview.grain === 'ad_group' ? (
                      <td className="px-2 py-1">{row.adGroupName ?? '—'}</td>
                    ) : null}
                    <td className="tabular px-2 py-1 text-[10px] text-[color:var(--color-muted)]">
                      {row.campaignId}
                    </td>
                    <td className="tabular px-2 py-1">{row.spend.toLocaleString('ar-EG')}</td>
                    <td className="tabular px-2 py-1">
                      {(row.metrics.impressions ?? 0).toLocaleString('ar-EG')}
                    </td>
                    <td className="tabular px-2 py-1">{(row.metrics.clicks ?? 0).toLocaleString('ar-EG')}</td>
                    <td className="tabular px-2 py-1">
                      {(row.metrics.conversions ?? 0).toLocaleString('ar-EG')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {preview.rejected.length > 0 ? (
            <ul className="flex flex-col gap-1 text-[10px] text-[color:var(--color-danger)]">
              {preview.rejected.map((row) => (
                <li key={row.line}>
                  سطر {row.line}: {row.reason}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="flex items-center gap-3">
            <Button size="sm" disabled={busy !== null} onClick={() => void commit()}>
              {busy === 'commit' ? '...' : `اعتمد الاستيراد (${preview.accepted} صف)`}
            </Button>
            <button
              type="button"
              className="text-[11px] text-[color:var(--color-muted)] hover:text-[color:var(--color-ink)]"
              onClick={() => {
                setPreview(null);
                setContent(null);
                setFilename(null);
              }}
            >
              إلغاء
            </button>
          </div>
        </div>
      ) : null}

      {result ? (
        <div className={`${panel} p-3 text-[11px]`}>
          <p className="text-[color:var(--color-ok)]">
            تم الاستيراد على مستوى {result.grain === 'ad_group' ? 'المجموعة الإعلانية' : 'الحملة'}:{' '}
            {result.rowsImported} صف، {result.metricsWritten} قيمة، {result.days} يوم،{' '}
            {result.campaignsCreated} حملة جديدة، {result.campaignsUpdated} حملة محدّثة
            {result.grain === 'ad_group' ? `، ${result.adGroupsCreated} مجموعة إعلانية جديدة` : ''}
            {result.rowsRejected > 0 ? `، ${result.rowsRejected} صف مرفوض` : ''}
          </p>
          <p className="mt-1 text-[10px] text-[color:var(--color-muted)]">
            الدفعة {result.batchId} — إعادة استيراد نفس الملف تستبدل نفس الأرقام ولا تضاعفها
          </p>
        </div>
      ) : null}
    </div>
  );
}
