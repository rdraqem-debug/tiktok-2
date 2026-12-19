/**
 * Status and kind enums are internal. The screen shows the Arabic label, and an
 * unknown value shows a neutral Arabic word, never the slug.
 */
const STATUS_LABELS: Record<string, string> = {
  draft: "مسودة",
  ready: "جاهز",
  sent: "مرفوع",
  failed: "فشل",
  expired: "قديم",
  pending: "بانتظار التحقق",
  connected: "مربوط",
  unconfigured: "غير مربوط",
  read_only: "قراءة فقط",
  degraded: "متعثر",
  revoked: "انتهت الصلاحية",
  error: "خطأ",
  live: "مباشر",
  paused: "متوقف",
  archived: "مؤرشف",
  active: "نشط",
  inactive: "غير نشط",
  completed: "مكتمل",
  canceled: "ملغي",
  done: "تم",
  running: "شغال",
  scheduled: "مجدول",
  queued: "في الانتظار",
  reached: "وصل",
  opened: "اتفتح",
  clicked: "اتداس",
  bounced: "مرتجع",
  approved: "معتمد",
  rejected: "مرفوض",
  new: "جديد",
  delivered: "تم التسليم",
  read: "مقروء",
  subscribed: "مشترك",
  unsubscribed: "ألغى الاشتراك",
  suppressed: "مكبوت",
  not_connected: "مش مربوط",
  skipped: "اتخطى",
  open: "مفتوح",
  applied: "اتطبّق",
  confirmed: "مؤكد",
  ENABLE: "مفعّلة",
  DISABLE: "موقوفة",
  opted_in: "موافق",
  opted_out: "موقوف",
};

const KIND_LABELS: Record<string, string> = {
  segment: "شريحة",
  audience: "جمهور",
  campaign: "حملة",
  journey: "رحلة",
  alert: "تنبيه",
  budget: "ميزانية",
  pacing: "إيقاع الصرف",
  creative: "إبداع",
  connection: "اتصال",
  approval: "موافقة",
  system: "النظام",
};

export function statusLabel(value: string | null | undefined): string {
  if (!value) return "حالة غير معروفة";
  return STATUS_LABELS[value] ?? "حالة غير معروفة";
}

export function kindLabel(value: string | null | undefined): string {
  if (!value) return "غير معروف";
  return KIND_LABELS[value] ?? "غير معروف";
}
