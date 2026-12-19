import type { Metadata } from 'next';
import { AccountProvider } from '@/components/account-provider';
import { activeAccount } from '@/lib/api';
import { ProvenanceBanner } from '@/components/provenance-banner';
import { SessionNotice } from '@/components/session-notice';
import { SignOut } from '@/components/sign-out';
import '../globals.css';

export const metadata: Metadata = {
  title: 'رقيم — منصة تشغيل إعلانات تيك توك',
  description: 'لوحة تشغيل إعلانات تيك توك: قراءة فقط في المرحلة الأولى، وكل كتابة تمر على قائمة الموافقات.',
};

const NAV = [
  { href: '/', label: 'النظرة العامة' },
  { href: '/campaigns', label: 'الحملات' },
  { href: '/approvals', label: 'قائمة الموافقات' },
  { href: '/audiences', label: 'الجماهير' },
  { href: '/coupons', label: 'الكوبونات' },
  { href: '/import', label: 'استيراد التصدير' },
  { href: '/wallet', label: 'الرصيد والفواتير' },
  { href: '/report', label: 'التقرير اليومي' },
  { href: '/analytics', label: 'التحليلات' },
  { href: '/alerts', label: 'التنبيهات' },
  { href: '/email', label: 'البريد' },
  { href: '/audit', label: 'سجل التغييرات' },
  { href: '/creatives', label: 'مكتبة الإبداعات' },
  { href: '/policy', label: 'بوابة السياسات' },
  { href: '/agents', label: 'الموظفون والنماذج' },
  { href: '/crm', label: 'عملاء الـCRM' },
  { href: '/inbox', label: 'المحادثات' },
  { href: '/tracking', label: 'التتبع' },
  { href: '/templates', label: 'مكتبة القوالب' },
  { href: '/sms', label: 'حملات SMS' },
  { href: '/journeys', label: 'الرحلات' },
  { href: '/dashboard', label: 'اللوحة' },
  { href: '/connections', label: 'الاتصالات' },
  { href: '/audiences/exports', label: 'تصدير الجماهير' },
  { href: '/addresses', label: 'عناوين البريد' },
  { href: '/forms', label: 'النماذج' },
  { href: '/pages', label: 'الصفحات' },
  { href: '/segments', label: 'الشرائح' },
  { href: '/settings/scoring', label: 'درجة الاهتمام' },
  { href: '/messages', label: 'حملات الرسائل' },
  { href: '/settings', label: 'الصلاحيات والقواعد' },
  { href: '/settings/crm', label: 'الربط بالـCRM' },
  { href: '/settings/whatsapp', label: 'واتساب (Cloud API)' },
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const account = await activeAccount();
  return (
    <html lang="ar" dir="rtl">
      <body className="min-h-screen">
        <div className="flex min-h-screen">
          <aside className="hidden w-[248px] shrink-0 flex-col border-l border-[color:var(--color-line)] bg-[color:var(--color-surface)] p-4 md:flex">
            <div className="mb-6">
              <p className="text-[11px] text-[color:var(--color-muted)]">رقيم</p>
              <p className="text-sm font-semibold">تشغيل إعلانات تيك توك</p>
            </div>
            <nav className="flex flex-col gap-1">
              {NAV.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="rounded-[10px] px-3 py-2 text-[13px] text-[color:var(--color-ink)] hover:bg-[color:var(--color-surface-2)]"
                >
                  {item.label}
                </a>
              ))}
            </nav>
            <div className="mt-auto rounded-[10px] border border-[color:var(--color-line)] p-3 text-[11px] text-[color:var(--color-muted)]">
              الإنشاء والتعديل داخل رقيم متاح. التنفيذ على تيك توك مقفول في المرحلة الأولى ويحتاج موافقة ثانية.
            </div>
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex h-16 items-center justify-between border-b border-[color:var(--color-line)] px-5">
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-[color:var(--color-accent)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--color-accent-ink)]">
                  تنفيذ تيك توك مقفول
                </span>
                <span className="text-[11px] text-[color:var(--color-muted)]">
                  {account.name || 'مفيش حساب'}
                  {' · '}
                  {account.source === 'connection'
                    ? `من اتصال «${account.platform}»`
                    : account.source === 'fallback'
                      ? 'مفيش اتصال — الحساب الافتراضي'
                      : 'مفيش حساب'}
                </span>
              </div>
              <SignOut />
            </header>
            <main className="min-w-0 flex-1 p-5">
            <SessionNotice />
            <ProvenanceBanner />
            <AccountProvider accountId={account.id}>{children}</AccountProvider></main>
          </div>
        </div>
      </body>
    </html>
  );
}
