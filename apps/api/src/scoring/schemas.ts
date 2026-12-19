import { z } from 'zod';

export const ruleUpdateSchema = z.object({
  points: z.number().int().min(-100).max(100).optional(),
  active: z.boolean().optional(),
});

export const recordEventSchema = z.object({
  contactKey: z.string().min(1),
  ruleCode: z.string().min(1),
  sourceKind: z.string().min(1),
  sourceId: z.string().min(1).optional(),
  occurredAt: z.string().datetime().optional(),
});
