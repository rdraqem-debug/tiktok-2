import { notFound } from 'next/navigation';
import { PublicForm } from '@/components/public-form';

export const dynamic = 'force-dynamic';

interface Block {
  type: string;
  props: Record<string, unknown>;
}

async function loadPage(slug: string) {
  const base = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3300';
  try {
    const response = await fetch(`${base}/p/${slug}`, { cache: 'no-store' });
    if (!response.ok) return null;
    return (await response.json()) as {
      title: string;
      blocks: Block[];
      seoTitle: string | null;
      seoDescription: string | null;
      formPublicKey: string | null;
    } | null;
  } catch {
    return null;
  }
}

async function loadForm(publicKey: string) {
  const base = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3300';
  try {
    const response = await fetch(`${base}/f/${publicKey}`, { cache: 'no-store' });
    if (!response.ok) return null;
    return (await response.json()) as {
      name: string;
      fields: Array<{ key: string; name_ar: string; type: string; required?: boolean }>;
      consentText: string;
      consentChannels: string[];
    } | null;
  } catch {
    return null;
  }
}

/** No auth: the page is public, the form is protected, and a draft is a 404. */
export default async function PublicLandingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await loadPage(slug);
  // Unknown slug and unpublished page are both a 404: a draft must not exist in
  // public, and a 200 with "not found" on it tells a crawler it is there.
  if (!page) notFound();
  if (!page) {
    return (
      <main dir="rtl" className="mx-auto flex min-h-screen max-w-[640px] flex-col justify-center gap-2 p-6">
        <h1 className="text-[18px] font-semibold">الصفحة غير موجودة</h1>
        <p className="text-[12px] text-[color:var(--color-muted)]">هذه الصفحة غير منشورة أو لم تُنشأ بعد.</p>
      </main>
    );
  }
  const form = page.formPublicKey ? await loadForm(page.formPublicKey) : null;

  return (
    <main dir="rtl" className="mx-auto flex min-h-screen max-w-[640px] flex-col gap-5 p-6">
      {page.blocks.map((block, index) => {
        if (block.type === 'hero') {
          return (
            <header key={index} className="flex flex-col gap-2">
              <h1 className="text-[22px] font-semibold">{String(block.props.headline ?? page.title)}</h1>
              {block.props.sub ? <p className="text-[13px] text-[color:var(--color-muted)]">{String(block.props.sub)}</p> : null}
            </header>
          );
        }
        if (block.type === 'text') {
          return <p key={index} className="text-[13px] leading-6">{String(block.props.text ?? '')}</p>;
        }
        if (block.type === 'bullets') {
          const items = Array.isArray(block.props.items) ? (block.props.items as string[]) : [];
          return (
            <ul key={index} className="list-disc ps-5 text-[13px]">
              {items.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          );
        }
        if (block.type === 'form' && form) {
          return (
            <section key={index} className="rounded-[10px] border border-[color:var(--color-line)] p-4">
              <h2 className="mb-3 text-[14px] font-semibold">{form.name}</h2>
              <PublicForm
                publicKey={page.formPublicKey as string}
                fields={form.fields}
                consentText={form.consentText}
                consentChannels={form.consentChannels}
              />
            </section>
          );
        }
        return null;
      })}
      {!page.blocks.some((block) => block.type === 'form') && form && page.formPublicKey ? (
        <section className="rounded-[10px] border border-[color:var(--color-line)] p-4">
          <h2 className="mb-3 text-[14px] font-semibold">{form.name}</h2>
          <PublicForm publicKey={page.formPublicKey} fields={form.fields} consentText={form.consentText} consentChannels={form.consentChannels} />
        </section>
      ) : null}
    </main>
  );
}
