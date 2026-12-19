import { z } from 'zod';

export const listQuerySchema = z.object({
  state: z.enum(['open', 'pending', 'closed']).optional(),
  assignee: z.string().max(200).optional(),
  q: z.string().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export const stateSchema = z.object({
  state: z.enum(['open', 'pending', 'closed']),
});

export const assigneeSchema = z.object({
  assignee: z.string().min(3).max(200).nullable(),
});

export const noteSchema = z.object({
  body: z.string().min(1).max(4000),
});

export const followUpSchema = z.object({
  dueAt: z.string().min(8).max(40),
  note: z.string().max(2000).nullish(),
  assignee: z.string().max(200).nullish(),
});

export const followUpStatusSchema = z.object({
  status: z.enum(['done', 'cancelled']),
});

export const savedReplySchema = z.object({
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(4000),
});

export const sendSchema = z
  .object({
    text: z.string().max(4096).optional(),
    template: z
      .object({
        name: z.string().min(1).max(120),
        language: z.string().min(2).max(10).default('ar'),
        bodyParams: z.array(z.string().max(1000)).max(10).optional(),
        headerParams: z.array(z.string().max(1000)).max(3).optional(),
      })
      .optional(),
  })
  .refine((value) => Boolean(value.template) || Boolean(value.text && value.text.trim().length > 0), {
    message: 'نص الرسالة أو قالب معتمد مطلوب',
  });

export const attributionSchema = z.object({
  contactKey: z.string().min(6).max(30),
  source: z.string().min(2).max(60),
  campaignId: z.string().max(120).nullish(),
  adGroupId: z.string().max(120).nullish(),
  adId: z.string().max(120).nullish(),
  sourceId: z.string().max(200).nullish(),
  sourceType: z.string().max(40).nullish(),
  ctwaClid: z.string().max(400).nullish(),
  raw: z.record(z.string(), z.unknown()).nullish(),
});

export const scanSchema = z.object({
  limit: z.coerce.number().int().min(1).max(2000).optional(),
});
