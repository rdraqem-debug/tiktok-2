import type { Metadata } from 'next';
import '../globals.css';

export const metadata: Metadata = { title: 'رقيم', robots: { index: false, follow: false } };

/** The public landing page: no session, no shell, nothing that looks like the admin. */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
