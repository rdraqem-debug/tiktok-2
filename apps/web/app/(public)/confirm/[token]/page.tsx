export const dynamic = 'force-dynamic';

/** The public confirmation page: one token, one click, and the address is verified. */
export default async function ConfirmPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const base = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3300';
  let result: { ok: boolean; address?: string; reason?: string } = { ok: false, reason: 'تعذّر الوصول للخادم' };
  try {
    const response = await fetch(`${base}/confirm/${token}`, { cache: 'no-store' });
    result = (await response.json()) as typeof result;
  } catch {
    // the default message stands
  }
  return (
    <main dir="rtl" className="mx-auto flex min-h-screen max-w-[520px] flex-col justify-center gap-3 p-6">
      <h1 className="text-[18px] font-semibold">{result.ok ? 'تم تأكيد العنوان' : 'لم يُؤكَّد العنوان'}</h1>
      <p className="text-[13px]">
        {result.ok
          ? `العنوان ${result.address ?? ''} صار موثّقًا، ويحق له استقبال رسائل البريد.`
          : result.reason ?? 'هذا الرابط غير صالح.'}
      </p>
    </main>
  );
}
