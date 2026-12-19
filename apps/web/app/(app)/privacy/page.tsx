export const dynamic = 'force-static';

export const metadata = { title: 'سياسة الخصوصية | رقيم' };

export default function PrivacyPage() {
  return (
    <div dir="rtl" className="mx-auto flex max-w-3xl flex-col gap-5 p-8 text-[13px] leading-7">
      <h1 className="text-xl font-semibold">سياسة الخصوصية — منصة رقيم لإدارة إعلانات تيك توك</h1>
      <p className="text-[11px] text-[color:var(--color-muted)]">آخر تحديث: 18 ديسمبر 2026</p>

      <h2 className="text-base font-semibold">ما نجمعه</h2>
      <p>
        بيانات حساب تيك توك المصرح به: معرّف الحساب الإعلاني واسمه، الحملات والمجموعات والإعلانات وبيانات الصرف
        والأداء، ونصوص الإبداعات ووسائطها. بيانات استخدام المنصة: من دخل، ومتى، وما الإجراء الذي طلبه، وسجل
        التغييرات والموافقات، ونتائج فحص السياسات. لا نجمع بيانات بطاقات دفع ولا نحتفظ بها.
      </p>

      <h2 className="text-base font-semibold">لماذا نجمعها</h2>
      <p>
        لتشغيل الحملات ومراجعتها ومراقبة الصرف وإنتاج التقارير، وللتدقيق في من فعل ماذا ومتى. لا نبيع البيانات
        ولا نشاركها مع أطراف أخرى، ولا نستخدمها للإعلان لنا.
      </p>

      <h2 className="text-base font-semibold">أين تُخزن</h2>
      <p>
        على خوادمنا الخاصة داخل الاتحاد الأوروبي، في قاعدة بيانات المنصة، ولا تُرسل إلا إلى واجهات تيك توك الرسمية
        بحسب التفويض الذي منحته.
      </p>

      <h2 className="text-base font-semibold">مدة الاحتفاظ</h2>
      <p>
        بيانات الحملات والإبداعات: ما دام الحساب مربوطًا، وتُحذف خلال 30 يومًا من إلغاء الربط. سجل التغييرات
        والموافقات: 24 شهرًا لأغراض التدقيق. سجلات الدخول: 90 يومًا.
      </p>

      <h2 className="text-base font-semibold">حقوقك</h2>
      <p>
        يمكنك طلب نسخة من بياناتك أو تصحيحها أو حذفها، وإلغاء ربط حساب تيك توك في أي وقت من إعدادات المنصة أو من
        حسابك لدى تيك توك. لطلب: <span dir="ltr">info@rdraqeem.com</span>
      </p>

      <h2 className="text-base font-semibold">الأمان</h2>
      <p>
        الاتصال مشفر، والدخول محمي بجلسة موقعة، وأسرار التطبيقات محفوظة في خزنة مشفرة، والصلاحيات محددة لكل
        مستخدم على مستوى الحساب الإعلاني.
      </p>

      <hr className="my-2 border-[color:var(--color-line)]" />

      <div dir="ltr" className="flex flex-col gap-4 text-[12px] leading-6">
        <h2 className="text-base font-semibold">Privacy Policy (English)</h2>
        <p>
          <strong>What we collect.</strong> Data from the TikTok account you authorise: ad account identifiers, campaigns,
          ad groups, ads, spend and performance data, creative text and media. Usage data: who signed in, when, which
          action they requested, the change and approval log, and policy check results. We do not collect or store
          payment card data.
        </p>
        <p>
          <strong>Why.</strong> To run and review campaigns, watch spend, produce reports and keep an audit trail. We do
          not sell your data or share it with third parties, and we do not use it for our own advertising.
        </p>
        <p>
          <strong>Where.</strong> On our own servers in the European Union, in the platform database. Data leaves only
          to TikTok&apos;s official APIs under the authorisation you granted.
        </p>
        <p>
          <strong>Retention.</strong> Campaign and creative data while the account is connected, deleted within 30 days
          of disconnecting. Change and approval log 24 months for audit. Sign-in records 90 days.
        </p>
        <p>
          <strong>Your rights.</strong> Request a copy, correction or deletion of your data, and revoke the TikTok
          connection at any time. Contact: info@rdraqeem.com
        </p>
        <p>
          <strong>Security.</strong> Encrypted transport, signed sessions, application secrets held in an encrypted
          vault, per-user permissions scoped to the ad account.
        </p>
      </div>
    </div>
  );
}
