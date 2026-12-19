-- Creative policy gate: the rule table that judges ad copy, and the checks it produced.
-- Re-runnable: this migration was applied by hand once, so every statement is idempotent.
do $$ begin
  create type policy_severity as enum ('block', 'warn');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type policy_verdict as enum ('pass', 'warn', 'block');
exception when duplicate_object then null;
end $$;

create table if not exists policy_rules (
  code text primary key,
  category text not null,
  severity policy_severity not null,
  title_ar text not null,
  description_ar text not null,
  pattern text not null,
  active boolean not null default true
);

create table if not exists creative_policy_checks (
  id text primary key,
  ad_account_id text not null references ad_accounts(id),
  ad_id text not null references ads(id),
  rule_code text not null,
  verdict policy_verdict not null,
  matched_text text,
  checked_at timestamptz not null default now()
);

create index if not exists creative_policy_checks_ad_idx on creative_policy_checks (ad_id, checked_at desc);
create index if not exists creative_policy_checks_account_idx on creative_policy_checks (ad_account_id, checked_at desc);

insert into policy_rules (code, category, severity, title_ar, description_ar, pattern) values
  ('health_claim', 'health', 'block', 'ادعاء صحي', 'لا يجوز وصف المنتج بأنه يعالج أو يشفي مرضا.', '(يعالج|يشفي|علاج نهائي|مضاد للفيروس)'),
  ('guarantee', 'claims', 'block', 'ضمان مطلق', 'الوعود المطلقة بنتيجة مضمونة ممنوعة في نص الإعلان.', '(مضمون 100|نتيجة مضمونة|مضمون|بدون أي مخاطر)'),
  ('before_after', 'health', 'block', 'قبل وبعد', 'وصف قبل وبعد ممنوع في الصحة والجمال.', '(قبل و بعد|قبل وبعد)'),
  ('superlative', 'claims', 'warn', 'تفضيل مطلق', 'التراكيب التفضيلية تحتاج دليلا موثقا.', '(الأفضل في|الأول في|الأقوى|رقم 1)'),
  ('price_claim', 'pricing', 'warn', 'ادعاء سعري', 'أي خصم أو سعر يحتاج مطابقة مع صفحة الهبوط.', '(خصم|مجانا|ببلاش|أرخص)'),
  ('urgency', 'pressure', 'warn', 'ضغط زمني', 'العبارات الزمنية المضغوطة ترفض إن كانت غير صحيحة.', '(ينتهي الليلة|آخر فرصة|الآن أو أبدا)'),
  ('contact_info', 'contact', 'warn', 'معلومات تواصل داخل النص', 'أرقام الهاتف والروابط مكانها الحقول المخصصة لا نص الإعلان.', '(05[0-9]{8}|\+966)'),
  ('competitor', 'comparison', 'warn', 'ذكر منافس', 'ذكر علامة منافسة بالاسم داخل نص الإعلان.', '(سناب شات|انستقرام|سناب)')
on conflict (code) do nothing;
