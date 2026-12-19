'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AdPreview } from '@/components/ad-preview';
import { Button } from '@/components/ui/button';

const field = 'w-full rounded-[8px] border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-2 py-1.5 text-[12px]';
const label = 'flex flex-col gap-1 text-[11px] text-[color:var(--color-muted)]';

const CTAS: [string, string][] = [
  ['SHOP_NOW', 'تسوّق الآن'],
  ['BOOK_NOW', 'احجز الآن'],
  ['LEARN_MORE', 'اعرف أكثر'],
  ['SIGN_UP', 'سجّل'],
  ['CONTACT_US', 'تواصل معنا'],
  ['DOWNLOAD', 'حمّل'],
];

export interface AdInit {
  id: string;
  name: string;
  creative: {
    hook?: string;
    cta?: string;
    landingUrl?: string;
    creativeUrl?: string;
    upload?: { dataUrl?: string; name?: string | null };
  };
}

export interface AssetOption {
  id: string;
  name: string;
  kind: string;
  width: number | null;
  height: number | null;
  byteSize: number | null;
  dataUrl: string | null;
  url: string | null;
}

/**
 * One ad inside an ad group: copy, call to action, landing link, and a creative
 * that is linked, uploaded, or picked from the library. The preview beside the
 * form renders the fields as they are typed.
 */
export function AdForm({
  accountId,
  adGroupId,
  ad,
  assets = [],
  approvalNote,
}: {
  accountId: string;
  adGroupId: string;
  ad?: AdInit;
  assets?: AssetOption[];
  approvalNote?: string;
}) {
  const router = useRouter();
  const editing = Boolean(ad);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState(ad?.name ?? '');
  const [copy, setCopy] = useState(ad?.creative?.hook ?? '');
  const [cta, setCta] = useState(ad?.creative?.cta ?? 'BOOK_NOW');
  const [landingUrl, setLandingUrl] = useState(ad?.creative?.landingUrl ?? '');
  const [creativeUrl, setCreativeUrl] = useState(ad?.creative?.creativeUrl ?? '');
  const [creativeData, setCreativeData] = useState<string | null>(null);
  const [creativeName, setCreativeName] = useState<string | null>(null);
  const [creativeAssetId, setCreativeAssetId] = useState('');

  const picked = assets.find((asset) => asset.id === creativeAssetId) ?? null;
  const previewMedia = creativeData ?? picked?.dataUrl ?? picked?.url ?? creativeUrl;

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {editing ? 'تعديل الإعلان' : 'إعلان جديد'}
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <form
        className="flex min-w-0 flex-1 flex-col gap-2"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError(null);
          setNotice(null);
          try {
            const response = await fetch(
              editing ? `/api/accounts/${accountId}/ads/${ad!.id}` : `/api/accounts/${accountId}/ad-groups/${adGroupId}/ads`,
              {
                method: editing ? 'PATCH' : 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  name,
                  copy,
                  cta,
                  landingUrl,
                  creativeUrl: creativeAssetId ? undefined : creativeUrl || undefined,
                  creativeData: creativeAssetId ? undefined : creativeData || undefined,
                  creativeName: creativeAssetId ? undefined : creativeName || undefined,
                  creativeAssetId: creativeAssetId || undefined,
                }),
              },
            );
            const payload = (await response.json().catch(() => null)) as
              | { error?: { message?: string }; pending?: boolean; message?: string }
              | null;
            if (!response.ok) {
              setError(payload?.error?.message ?? `HTTP ${response.status}`);
              return;
            }
            if (payload?.pending) {
              setNotice(payload.message ?? 'التعديل في قائمة الموافقات');
              router.refresh();
              return;
            }
            setOpen(false);
            setName('');
            setCopy('');
            setCreativeData(null);
            setCreativeName(null);
            setCreativeAssetId('');
            router.refresh();
          } catch {
            setError('تعذّر الوصول للخادم');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={label}>
            اسم الإعلان
            <input className={field} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
          </label>
          <label className={label}>
            زر الإجراء
            <select className={field} value={cta} onChange={(e) => setCta(e.target.value)}>
              {CTAS.map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          <label className={`${label} sm:col-span-2`}>
            النص الإعلاني
            <textarea
              className={field}
              rows={3}
              value={copy}
              onChange={(e) => setCopy(e.target.value)}
              required
              minLength={2}
              maxLength={500}
            />
          </label>
          <label className={label}>
            رابط الهبوط
            <input className={field} dir="ltr" type="url" value={landingUrl} onChange={(e) => setLandingUrl(e.target.value)} required />
          </label>
          <label className={label}>
            رابط الإبداع (صورة أو فيديو)
            <input
              className={field}
              dir="ltr"
              type="url"
              placeholder="https://…"
              value={creativeUrl}
              onChange={(e) => {
                setCreativeUrl(e.target.value);
                if (e.target.value) setCreativeAssetId('');
              }}
            />
          </label>
          <label className={`${label} sm:col-span-2`}>
            أو اختر من مكتبة الإبداعات
            <select
              className={field}
              value={creativeAssetId}
              onChange={(e) => {
                setCreativeAssetId(e.target.value);
                if (e.target.value) {
                  setCreativeData(null);
                  setCreativeName(null);
                }
              }}
            >
              <option value="">بلا اختيار من المكتبة</option>
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.name} · {asset.kind === 'video' ? 'فيديو' : 'صورة'}
                  {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className={`${label} sm:col-span-2`}>
            أو ارفع الملف (يُخزَّن في النظام وفي المكتبة، حتى 1.5 ميجابايت)
            <input
              className={field}
              type="file"
              accept="image/*,video/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) {
                  setCreativeData(null);
                  setCreativeName(null);
                  return;
                }
                if (file.size > 1_500_000) {
                  setError('الملف أكبر من 1.5 ميجابايت');
                  return;
                }
                const reader = new FileReader();
                reader.onload = () => {
                  setCreativeData(String(reader.result));
                  setCreativeName(file.name);
                  setCreativeAssetId('');
                  setError(null);
                };
                reader.readAsDataURL(file);
              }}
            />
            {creativeName ? <span className="text-[10px] text-[color:var(--color-muted)]">{creativeName}</span> : null}
            {picked ? (
              <span className="text-[10px] text-[color:var(--color-muted)]">
                من المكتبة: {picked.name}
                {picked.width && picked.height ? ` · ${picked.width}×${picked.height}` : ''}
              </span>
            ) : null}
          </label>
        </div>
        {approvalNote ? <p className="text-[10px] text-[color:var(--color-warn)]">{approvalNote}</p> : null}
        <div className="flex items-center gap-2">
          <Button size="sm" type="submit" disabled={busy}>
            {busy ? '...' : editing ? 'حفظ تعديل الإعلان' : 'حفظ الإعلان'}
          </Button>
          <Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
            إلغاء
          </Button>
          {error ? <span className="text-[11px] text-[color:var(--color-danger)]">{error}</span> : null}
          {notice ? <span className="text-[11px] text-[color:var(--color-warn)]">{notice}</span> : null}
        </div>
      </form>
      <AdPreview
        name={name || 'إعلان'}
        width={150}
        creative={{ hook: copy, cta, landingUrl, creativeUrl: creativeAssetId ? undefined : creativeUrl, upload: previewMedia ? { dataUrl: previewMedia } : undefined }}
      />
    </div>
  );
}
