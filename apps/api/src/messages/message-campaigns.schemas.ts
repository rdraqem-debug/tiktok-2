import { z } from 'zod';

const audienceSchema = z.union([
  z.object({
    kind: z.literal('filter'),
    optIn: z.enum(['any', 'opted_in', 'opted_out']).optional(),
    window: z.enum(['any', 'open', 'closed']).optional(),
    state: z.enum(['any', 'open', 'pending', 'closed']).optional(),
    campaignId: z.string().max(60).nullable().optional(),
    inactiveDays: z.number().int().min(1).max(365).nullable().optional(),
  }),
  z.object({
    kind: z.literal('crm_selection'),
    contacts: z
      .array(z.object({ phone: z.string().min(6).max(40), name: z.string().max(120).nullable().optional() }))
      .max(500),
  }),
]);

export const campaignSchema = z.object({
  name: z.string().min(2).max(120),
  templateName: z.string().min(1).max(120),
  templateLanguage: z.string().min(2).max(10).default('ar'),
  // Each parameter is either a fixed value for the whole campaign, or a field
  // read from that recipient. Positional: index 0 fills {{1}}.
  templateParams: z
    .array(z.union([z.string().max(200), z.object({ field: z.enum(['name', 'phone', 'campaign']) })]))
    .max(10)
    .optional(),
  audience: audienceSchema,
});

export const campaignSendSchema = z.object({
  dryRun: z.boolean().optional(),
  limit: z.number().int().min(1).max(500).optional(),
});
