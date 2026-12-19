import { z } from 'zod';

export const formFieldSchema = z.object({
  key: z.string().min(1).max(40),
  name_ar: z.string().min(1).max(80),
  type: z.enum(['text', 'tel', 'email', 'textarea', 'select']),
  required: z.boolean().optional(),
  options: z.array(z.string().max(80)).max(20).optional(),
  placeholder: z.string().max(120).optional(),
});

export const createFormSchema = z.object({
  name: z.string().min(1).max(120),
  fields: z.array(formFieldSchema).min(1).max(12),
  consentText: z.string().min(1).max(600),
  consentChannels: z.array(z.enum(['whatsapp', 'email', 'sms'])).min(1),
  successAction: z.enum(['message', 'redirect', 'whatsapp']).optional(),
  successMessage: z.string().max(400).optional(),
  redirectUrl: z.string().url().max(400).optional(),
  whatsappNumber: z.string().max(30).optional(),
  allowedOrigins: z.array(z.string().max(200)).max(20).optional(),
});

export const updateFormSchema = createFormSchema.partial().extend({
  status: z.enum(['draft', 'live', 'paused']).optional(),
});

export const createPageSchema = z.object({
  slug: z.string().min(2).max(60).regex(/^[a-z0-9-]+$/),
  title: z.string().min(1).max(160),
  blocks: z.array(z.object({ type: z.enum(['hero', 'text', 'bullets', 'form', 'image']), props: z.record(z.string(), z.unknown()) })).max(30),
  formId: z.string().max(80).optional(),
  seoTitle: z.string().max(160).optional(),
  seoDescription: z.string().max(300).optional(),
});

export const updatePageSchema = createPageSchema.partial().extend({
  status: z.enum(['draft', 'live', 'paused']).optional(),
});

export const submitSchema = z.object({
  submission_id: z.string().min(8).max(80),
  _hp: z.string().max(200).optional(),
  _t: z.union([z.string(), z.number()]).optional(),
  consent: z.boolean().optional(),
  utm: z.record(z.string(), z.string().max(200)).optional(),
  ctwa_clid: z.string().max(400).optional(),
  ttclid: z.string().max(400).optional(),
}).passthrough();
