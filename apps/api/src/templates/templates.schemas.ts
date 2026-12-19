import { z } from 'zod';

const channelSchema = z.enum(['whatsapp', 'email', 'sms']);

const variableSchema = z.object({
  name: z.string().min(1).max(40),
  label_ar: z.string().max(80).optional(),
  sample: z.string().max(200).optional(),
  required: z.boolean().optional(),
  source: z.enum(['contact', 'campaign', 'fixed']).optional(),
});

export const templateCreateSchema = z.object({
  channel: channelSchema,
  slug: z.string().min(2).max(60).regex(/^[a-z0-9_]+$/, 'المعرّف بحروف صغيرة وأرقام وشرطة سفلية فقط'),
  nameAr: z.string().min(2).max(120),
  language: z.string().min(2).max(10).optional(),
  category: z.string().min(2).max(40).optional(),
  subject: z.string().max(200).nullable().optional(),
  bodyText: z.string().min(1).max(20000),
  bodyHtml: z.string().max(60000).nullable().optional(),
  variables: z.array(variableSchema).max(40).optional(),
  whatsappTemplateId: z.string().max(160).nullable().optional(),
});

export const templateUpdateSchema = z.object({
  nameAr: z.string().min(2).max(120).optional(),
  language: z.string().min(2).max(10).optional(),
  category: z.string().min(2).max(40).optional(),
  subject: z.string().max(200).nullable().optional(),
  bodyText: z.string().min(1).max(20000).optional(),
  bodyHtml: z.string().max(60000).nullable().optional(),
  variables: z.array(variableSchema).max(40).optional(),
});

export const templateListSchema = z.object({
  channel: channelSchema.optional(),
  status: z.enum(['draft', 'pending_approval', 'approved', 'rejected', 'archived']).optional(),
  language: z.string().max(10).optional(),
});

export const templateRejectSchema = z.object({
  reason: z.string().min(2).max(400),
});

export const templatePreviewSchema = z.object({
  variables: z.record(z.string().max(40), z.string().max(2000)).optional(),
});
