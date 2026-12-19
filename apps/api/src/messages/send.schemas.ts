import { z } from 'zod';

export const testSendSchema = z.object({
  channel: z.enum(['whatsapp', 'email', 'sms']),
  address: z.string().min(3).max(200),
  templateId: z.string().max(80).nullable().optional(),
  templateName: z.string().max(120).nullable().optional(),
  language: z.string().max(10).nullable().optional(),
  pinnedVersion: z.number().int().min(1).nullable().optional(),
  contactId: z.string().max(120).nullable().optional(),
  variables: z.record(z.string().max(40), z.string().max(2000)).optional(),
});
