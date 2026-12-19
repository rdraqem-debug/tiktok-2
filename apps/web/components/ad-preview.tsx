const CTA_LABEL: Record<string, string> = {
  SHOP_NOW: 'تسوّق الآن',
  BOOK_NOW: 'احجز الآن',
  LEARN_MORE: 'اعرف أكثر',
  SIGN_UP: 'سجّل',
  CONTACT_US: 'تواصل معنا',
  DOWNLOAD: 'حمّل',
  ORDER_NOW: 'اطلب الآن',
  WATCH_NOW: 'شاهد الآن',
  INSTALL_NOW: 'ثبّت الآن',
  GET_QUOTE: 'اطلب عرض سعر',
  MESSAGE_US: 'راسلنا',
  APPLY_NOW: 'قدّم الآن',
};

export interface PreviewCreative {
  hook?: string;
  cta?: string;
  landingUrl?: string;
  creativeUrl?: string;
  upload?: { dataUrl?: string; name?: string | null };
}

function hostOf(url: string | undefined): string {
  if (!url) return '';
  try {
    return new URL(url).host;
  } catch {
    return url.replace(/^https?:\/\//, '').split('/')[0] ?? '';
  }
}

/**
 * The ad as it will appear in the feed: the stored creative, the copy over it,
 * and the call to action. It renders from the same fields the ad row stores, so
 * what a buyer previews is what was saved, not a second description of it.
 */
export function AdPreview({
  name,
  creative,
  brand = 'Raqeem',
  width = 180,
}: {
  name: string;
  creative: PreviewCreative;
  brand?: string;
  width?: number;
}) {
  const media = creative.upload?.dataUrl ?? creative.creativeUrl;
  const isVideo =
    Boolean(media?.startsWith('data:video/')) || /\.(mp4|mov|webm|m4v)(\?|$)/i.test(creative.creativeUrl ?? '');
  const cta = CTA_LABEL[creative.cta ?? ''] ?? creative.cta ?? 'اعرف أكثر';

  return (
    <figure className="shrink-0" style={{ width }}>
      <div className="relative aspect-[9/16] w-full overflow-hidden rounded-[12px] border border-[color:var(--color-line)] bg-black">
        {media ? (
          isVideo ? (
            <video src={media} className="h-full w-full object-cover" muted playsInline preload="metadata" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={media} alt={name} className="h-full w-full object-cover" />
          )
        ) : (
          <div className="flex h-full items-center justify-center px-2 text-center text-[10px] text-white/50">
            لا يوجد إبداع محفوظ لهذا الإعلان
          </div>
        )}
        <span className="absolute top-1.5 start-1.5 rounded-[3px] bg-black/55 px-1 py-[1px] text-[8px] text-white">
          إعلان
        </span>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-2 pb-2 pt-6">
          <p className="line-clamp-3 text-[10px] leading-4 text-white">{creative.hook ?? '—'}</p>
          <div className="mt-1.5 flex items-center justify-between gap-1">
            <span className="truncate text-[8px] text-white/60" dir="ltr">
              {hostOf(creative.landingUrl)}
            </span>
            <span className="rounded-[4px] bg-white px-1.5 py-[2px] text-[9px] font-semibold text-black">{cta}</span>
          </div>
        </div>
      </div>
      <figcaption className="mt-1 truncate text-[9px] text-[color:var(--color-muted)]">
        {brand} · معاينة تقريبية
      </figcaption>
    </figure>
  );
}
