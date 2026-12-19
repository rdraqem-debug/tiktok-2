import { z } from 'zod';

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'التاريخ يجب أن يكون YYYY-MM-DD');
const optionalDate = z.union([dateOnly, z.literal(''), z.null()]).optional();

export const OBJECTIVES = [
  'TRAFFIC',
  'LEAD_GENERATION',
  'CONVERSIONS',
  'REACH',
  'VIDEO_VIEWS',
  'APP_PROMOTION',
] as const;

export const CTAS = ['SHOP_NOW', 'LEARN_MORE', 'SIGN_UP', 'CONTACT_US', 'DOWNLOAD', 'BOOK_NOW'] as const;

export const GENDERS = ['all', 'male', 'female'] as const;

export const PLACEMENTS = ['tiktok', 'pangle', 'global_app_bundle'] as const;

/** A campaign a human builds in the portal: the fields a buyer actually sets. */
export const campaignInput = z.object({
  name: z.string().trim().min(2).max(120),
  objective: z.enum(OBJECTIVES),
  budget: z.coerce.number().positive().max(10_000_000),
  budgetMode: z.enum(['daily', 'total']),
  startsAt: optionalDate,
  endsAt: optionalDate,
  destinationUrl: z.string().trim().url().max(2000),
});
export type CampaignInput = z.infer<typeof campaignInput>;

/** Only the fields present are changed, so a rename cannot blank the budget. */
export const campaignPatch = campaignInput.partial();
export type CampaignPatch = z.infer<typeof campaignPatch>;

export const adGroupInput = z.object({
  name: z.string().trim().min(2).max(120),
  country: z.string().trim().length(2).regex(/^[A-Za-z]{2}$/),
  ageMin: z.coerce.number().int().min(13).max(65),
  ageMax: z.coerce.number().int().min(13).max(65),
  gender: z.enum(GENDERS),
  interests: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  placements: z.array(z.enum(PLACEMENTS)).min(1).max(3),
  audienceId: z.string().trim().max(80).optional().or(z.literal('')),
  budget: z.coerce.number().positive().max(10_000_000).optional(),
});
export type AdGroupInput = z.infer<typeof adGroupInput>;
export const adGroupPatch = adGroupInput.partial();

const dataUrl = z
  .string()
  .max(2_000_000, 'الملف أكبر من 1.5 ميجابايت تقريباً')
  .regex(/^data:(image|video)\/[a-z0-9.+-]+;base64,/i, 'الملف يجب أن يكون صورة أو فيديو');

const adBase = z.object({
    name: z.string().trim().min(2).max(120),
    copy: z.string().trim().min(2).max(500),
    cta: z.enum(CTAS),
    landingUrl: z.string().trim().url().max(2000),
    creativeUrl: z.string().trim().url().max(2000).optional().or(z.literal('')),
    creativeData: dataUrl.optional(),
    creativeName: z.string().trim().max(160).optional(),
    /** Pick a file already in the creative library instead of uploading it again. */
    creativeAssetId: z.string().trim().max(80).optional().or(z.literal('')),
});

export const adInput = adBase.refine(
  (value) => Boolean(value.creativeUrl) || Boolean(value.creativeData) || Boolean(value.creativeAssetId),
  {
    message: 'الإعلان يحتاج رابط إبداع أو ملفاً مرفوعاً أو اختياراً من المكتبة',
    path: ['creativeUrl'],
  },
);
export type AdInput = z.infer<typeof adBase>;
export const adPatch = adBase.partial();
