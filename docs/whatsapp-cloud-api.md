# واتساب عبر WhatsApp Cloud API الرسمي

هذا الموصل هو الطريق الوحيد بين نظام تيك توك والـCRM لرسائل واتساب: لا جسر غير رسمي، ولا QR، ولا سحب من الويب. ميتا ترسل، ميتا توقّع، ونحن نخزّن ونمرّر.

## ما بنيناه وأين

| الجزء | الملف |
|---|---|
| منطق الموصل (توقيع، إرسال، تخزين، تمرير للـCRM) | `packages/whatsapp` |
| المسارات (webhook، حالة، إرسال) | `apps/api/src/whatsapp` |
| صفحة الحالة والإرسال الحقيقي | `apps/web/app/settings/whatsapp` |
| الجداول | `packages/db/drizzle/0008_whatsapp.sql` |
| الرد من صندوق وارد الـCRM عبر الموصل | الـCRM: `src/lib/integrations/raqeem-whatsapp.ts` + `sendToConversation` |

## المسارات

| المسار | من يتكلم معه | التصديق |
|---|---|---|
| `GET /api/whatsapp/webhook` | ميتا (تحقق الاشتراك) | `hub.verify_token` |
| `POST /api/whatsapp/webhook` | ميتا (رسائل + حالات) | `X-Hub-Signature-256` على البايتات الخام |
| `GET /api/whatsapp/state` | الصفحة | جلسة المستخدم |
| `GET /api/whatsapp/messages` | الصفحة | جلسة المستخدم |
| `POST /api/whatsapp/messages` | الصفحة (إرسال تجريبي) | جلسة المستخدم |
| `POST /api/whatsapp/relay/messages` | الـCRM (رد من صندوق الوارد) | `Authorization: Bearer <WHATSAPP_RELAY_TOKEN>` |

## الأحداث

1. **وارد:** توقيع يُتحقق منه على البايتات الخام → صف في `whatsapp_messages` بمعرّف ميتا (`provider_message_id` فريد) → حدث `message.received` في طابور الـCRM (`crm_events`) → تفريغ فوري. الـCRM يخزّنه في محادثة العميل على قناة `whatsapp`، وينشئ حساب القناة `raqeem_cloud` أول مرة.
2. **حالات:** كل `status` (sent / delivered / read / failed) يُسجَّل في `whatsapp_status_events`، والصف في `whatsapp_messages` يتقدّم للأمام فقط (sent → delivered → read)، والفشل يُطبَّق دائماً مع رمز ميتا وسببه.
3. **صادر:** إما من الصفحة أو من الـCRM عبر `/relay/messages`. الصف يُكتب بحالته ومعرّف ميتا، ثم تُحدّثه ردود الحالة.

## المتغيرات

| المتغير | معناه |
|---|---|
| `WHATSAPP_PHONE_NUMBER_ID` | معرّف رقم واتساب من Meta (ليس الرقم نفسه) |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | معرّف حساب واتساب للأعمال (WABA) |
| `WHATSAPP_ACCESS_TOKEN` | رمز وصول دائم من مستخدم نظام (System User) |
| `WHATSAPP_APP_SECRET` | سر التطبيق: به يُتحقق من توقيع الـwebhook |
| `WHATSAPP_VERIFY_TOKEN` | كلمة التحقق التي تُكتب في إعداد الـwebhook عند ميتا |
| `WHATSAPP_RELAY_TOKEN` | مفتاح الـCRM للإرسال عبر الموصل |
| `WHATSAPP_MODE` | `sandbox` (أرقام اختبار فقط) أو `production` |
| `WHATSAPP_TEST_RECIPIENTS` | أرقام مسموح بها في الوضع التجريبي، بينها فاصلة |
| `WHATSAPP_GRAPH_BASE_URL` | `https://graph.facebook.com` إلا في الاختبار |
| `WHATSAPP_API_VERSION` | `v21.0` افتراضياً |

كلها في `deploy/.env` وتصل إلى حاوية الـAPI. القيم الفارغة تُعامَل كغير مضبوطة، والصفحة تسمّي كل ناقص.

## الـCRM

- `RAQEEM_WHATSAPP_URL=https://tiktok.rdraqeem.com/api/whatsapp/relay/messages`
- `RAQEEM_WHATSAPP_TOKEN=<WHATSAPP_RELAY_TOKEN>`

المحادثة التي حسابها `provider = raqeem_cloud` تُرسل عبر الموصل؛ أي حساب آخر يكمل على مساره القديم.

## ما يجب إنشاؤه عند ميتا للإنتاج

1. تطبيق في `developers.facebook.com` (نوع Business) وإضافة منتج **WhatsApp**.
2. رقم واتساب للأعمال: إما رقم اختبار ميتا (فوري) أو رقم الشركة مع التحقق.
3. **System User** دائم في Business Manager، وتوليد رمز وصول له بصلاحيتي `whatsapp_business_messaging` و`whatsapp_business_management` — هذا الرمز لا ينتهي بعد 24 ساعة.
4. في WhatsApp → Configuration: Webhook URL = `https://tiktok.rdraqeem.com/api/whatsapp/webhook`، وVerify token = قيمة `WHATSAPP_VERIFY_TOKEN`، ثم Subscribe على حقل `messages`.
5. سر التطبيق (App Secret) من Settings → Basic.
6. قالب معتمد (مثل `hello_world`) لفتح المحادثة قبل أن يكتب العميل؛ بعد أن يكتب، يُسمح بالرد الحر داخل 24 ساعة.

## إثبات المسار قبل وصول بيانات ميتا

`scripts/whatsapp-sandbox-check.mjs` يشغّل بديلاً محلياً لنقطة Graph ويمرّر 12 فحصاً على الكود المنشور نفسه: تحقق الاشتراك، رفض الكلمة الخطأ، رسالة واردة موقّعة، إعادة التسليم، توقيع مزيّف، رد عبر الموصّل، رفضه بلا مفتاح، حالات sent/delivered/read، قالب، ورفض رقم خارج قائمة الاختبار.
