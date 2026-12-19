/**
 * What a refusal means, in the operator's words, and what fixes it.
 *
 * The API returns a code and a sentence. A screen that shows only counts turns a
 * refusal into "أُرسل 0 · رُفض 0", which reads as a broken system or, worse, as a
 * send. So every code the send path can return is named here with the sentence it
 * carries and the thing the operator can do about it.
 */
export interface RefusalView {
  code: string;
  title: string;
  detail: string;
  fix: string | null;
}

const CATALOGUE: Record<string, { title: string; fix: string | null }> = {
  no_recipients: {
    title: 'لا مستلمين لهذه الحملة',
    fix: 'راجع الجمهور: القائمة التي تُحل الآن فارغة. أضف عنوانًا أو اختر جمهورًا آخر، ثم أرسل.',
  },
  segment_stale: {
    title: 'تعريف الشريحة تغيّر بعد الاعتماد',
    fix: 'افتح الشريحة، احسب الأعضاء من جديد، ثم اعتمد القائمة الجديدة في حملة جديدة.',
  },
  segment_membership_changed: {
    title: 'أعضاء الشريحة تغيّروا بعد الاعتماد',
    fix: 'افتح الشريحة، اعرض الأعضاء والعدد الآن، ثم اعتمد القائمة الجديدة قبل الإرسال.',
  },
  segment_empty: {
    title: 'الشريحة فارغة',
    fix: 'احسب الشريحة. إن بقيت فارغة، فراجع قواعدها: لا أحد يطابقها الآن.',
  },
  segment_not_found: {
    title: 'الشريحة غير موجودة',
    fix: null,
  },
  no_address: {
    title: 'لا عنوان لأي عضو على هذه القناة',
    fix: 'أضف عنوانًا لهذه القناة لأعضاء الشريحة، أو اختر جمهورًا آخر.',
  },
  address_unverified: {
    title: 'العنوان غير موثّق',
    fix: 'أكّد العنوان أولًا: نقر رابط التأكيد أو ردّ على واتساب. الموافقة من نموذج وحدها لا تكفي للبريد التسويقي.',
  },
  domain_unverified: {
    title: 'نطاق الإرسال غير موثّق',
    fix: 'أضف سجلات SPF وDKIM وDMARC للنطاق عند مزوّد البريد، ثم أعد المحاولة.',
  },
  sender_unapproved: {
    title: 'معرّف المرسل غير معتمد',
    fix: 'اعتمد معرّف المرسل من مزوّد SMS أولًا، ثم أعد المحاولة.',
  },
  no_opt_in: {
    title: 'لا موافقة مسجّلة لهذا العنوان',
    fix: 'سجّل الموافقة بمصدرها من صفحة جهة الاتصال، أو استبعد هذا العنوان من الحملة.',
  },
  cancelled: {
    title: 'الحملة ملغاة',
    fix: null,
  },
};

const FALLBACK = 'لم يُرسل شيء. الحملة بقيت في حالتها.';

export function describeRefusal(code: string | null | undefined, detail?: string | null): RefusalView {
  const key = (code ?? '').trim();
  const known = CATALOGUE[key];
  return {
    code: key || 'refused',
    title: known?.title ?? 'رُفض الإرسال',
    detail: (detail && detail.trim()) || FALLBACK,
    fix: known ? known.fix : null,
  };
}
