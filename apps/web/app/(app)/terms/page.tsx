export const dynamic = 'force-static';

export const metadata = { title: 'شروط الاستخدام | رقيم' };

export default function TermsPage() {
  return (
    <div dir="rtl" className="mx-auto flex max-w-3xl flex-col gap-5 p-8 text-[13px] leading-7">
      <h1 className="text-xl font-semibold">شروط الاستخدام — منصة رقيم لإدارة إعلانات تيك توك</h1>
      <p className="text-[11px] text-[color:var(--color-muted)]">آخر تحديث: 18 ديسمبر 2026</p>

      <p>
        هذه الشروط تحكم استخدام منصة رقيم (Raqeem Ads) المقدمة من شركة رقيم الذهبي، الرياض، المملكة العربية
        السعودية، الرقم الوطني الموحد 7055633684. باستخدامك المنصة فإنك توافق على ما ورد فيها.
      </p>

      <h2 className="text-base font-semibold">1. طبيعة الخدمة</h2>
      <p>
        رقيم أداة تشغيل داخلية لإدارة إعلانات تيك توك: قراءة الحملات والمجموعات والإعلانات، طلب تغييرات على
        الميزانية والحالة، مراجعة الإبداعات قبل النشر، ومراقبة الصرف والتقارير. المنصة تعمل على حسابات إعلانية
        يملكها المستخدم أو يُدار عنها بتفويض منه، ولا تملك حسابات إعلانية بنفسها.
      </p>

      <h2 className="text-base font-semibold">2. الحساب والتفويض</h2>
      <p>
        الدخول متاح للمستخدمين المصرح لهم فقط. أنت مسؤول عن سرية بيانات الدخول وعن كل إجراء يتم من حسابك. ربط
        حساب تيك توك يتم بموافقتك عبر صفحة تفويض تيك توك الرسمية، ويمكنك إلغاء التفويض في أي وقت من حسابك لدى
        تيك توك.
      </p>

      <h2 className="text-base font-semibold">3. الإنفاق الإعلاني</h2>
      <p>
        أي تغيير على ميزانية أو حالة حملة يُسجل كطلب تغيير ويُنفذ بعد الموافقة. المبالغ التي تصرفها الحملات تُخصم
        من حسابك الإعلاني لدى تيك توك وفق شروط تيك توك، وليست مستحقة لرقيم. لا نضمن نتائج أداء أي حملة.
      </p>

      <h2 className="text-base font-semibold">4. الاستخدام المقبول</h2>
      <p>
        يمنع استخدام المنصة في مخالفة سياسات تيك توك الإعلانية أو الأنظمة المعمول بها في المملكة العربية
        السعودية، أو محاولة الوصول إلى حسابات لا تملكها، أو تعطيل الخدمة.
      </p>

      <h2 className="text-base font-semibold">5. حدود المسؤولية</h2>
      <p>
        تُقدَّم الخدمة كما هي. لا نتحمل مسؤولية انقطاع واجهات تيك توك أو تغييرها، أو أي خسارة غير مباشرة ناتجة
        عن استخدام المنصة. مسؤوليتنا الإجمالية لا تتجاوز ما دفعته مقابل الخدمة في آخر ثلاثة أشهر.
      </p>

      <h2 className="text-base font-semibold">6. التغييرات والتواصل</h2>
      <p>
        قد نحدّث هذه الشروط وننشر النسخة الجديدة على هذه الصفحة. لأي استفسار:
        <span dir="ltr"> info@rdraqeem.com</span>
      </p>

      <hr className="my-2 border-[color:var(--color-line)]" />

      <div dir="ltr" className="flex flex-col gap-4 text-[12px] leading-6">
        <h2 className="text-base font-semibold">Terms of Service (English)</h2>
        <p>
          Raqeem Ads is an internal TikTok advertising operations platform provided by Raqeem Al-Dhahabi Company,
          Riyadh, Saudi Arabia (unified national number 7055633684). By using it you agree to these terms.
        </p>
        <p>
          The service reads campaigns, ad groups and ads, requests changes to budget and status, reviews creatives
          before publishing, and reports on spend. It acts only on ad accounts that you own or authorise through
          TikTok&apos;s official authorization flow; it owns no ad accounts. Access is limited to authorised users, who
          are responsible for their credentials and for actions taken from their account.
        </p>
        <p>
          Budget and status changes are recorded as change requests and applied after approval. Advertising spend is
          charged by TikTok to your own ad account under TikTok&apos;s terms and is not owed to Raqeem. We do not guarantee
          campaign performance. The service is provided as is, without liability for indirect loss or for TikTok API
          interruptions.
        </p>
        <p>Contact: info@rdraqeem.com</p>
      </div>
    </div>
  );
}
