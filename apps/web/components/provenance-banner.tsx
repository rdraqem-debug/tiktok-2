import { api } from '@/lib/api';

/**
 * What the figures on these pages actually are.
 *
 * The seed writes metric rows without a source dimension, so the API can tell a
 * seeded figure from an imported or synced one. A page never presents seeded
 * numbers as the account's real performance: the label travels with the page.
 */
export async function ProvenanceBanner() {
  const provenance = await api.provenance();
  if (!provenance) return null;

  if (provenance.demo) {
    return (
      <div className="rounded-[10px] border border-[color:var(--color-warn)]/40 bg-[#3a2c12] px-4 py-2 text-[12px] text-[color:var(--color-warn)]">
        <span className="font-semibold">حساب تجريبي.</span>{' '}
        أرقام الإعلانات في البوابة بيانات تجريبية مزروعة ({provenance.seededMetrics} من{' '}
        {provenance.totalMetrics} قراءة)، وتحتاج ربط حساب TikTok لعرض أرقامك الحقيقية. عملاء الـCRM
        معروضون من قاعدة بياناتك الفعلية.
      </div>
    );
  }

  if (provenance.figuresFrom === 'mixed') {
    return (
      <div className="rounded-[10px] border border-[color:var(--color-warn)]/40 bg-[#3a2c12] px-4 py-2 text-[12px] text-[color:var(--color-warn)]">
        بعض أرقام الإعلانات في البوابة ما زالت بيانات تجريبية ({provenance.seededMetrics} قراءة
        مزروعة)، والبعض الآخر من مزامنة أو استيراد. الأرقام التجريبية لن تُحتسب مع الحقيقية.
      </div>
    );
  }

  if (provenance.figuresFrom === 'import') {
    return (
      <div className="rounded-[10px] rounded-b-none border border-[color:var(--color-line)] bg-[color:var(--color-surface-2)] px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
        الأرقام هنا من ملف استيراد ({provenance.importedBatches} ملف)، وليست من مزامنة مباشرة مع TikTok.
      </div>
    );
  }

  return null;
}

/** The plain statement a page owes the reader when its real job needs the connection. */
export async function NeedsTikTok({ what }: { what: string }) {
  const provenance = await api.provenance();
  if (!provenance || provenance.connected) return null;
  return (
    <div className="rounded-[10px] border border-[color:var(--color-line)] bg-[color:var(--color-surface)] px-4 py-2 text-[12px] text-[color:var(--color-muted)]">
      <span className="font-semibold text-[color:var(--color-ink)]">تحتاج ربط TikTok:</span> {what}
    </div>
  );
}
