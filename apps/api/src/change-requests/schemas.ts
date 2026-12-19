import { z } from 'zod';

const FORBIDDEN_PAYLOAD_KEYS = /(token|secret|password|credential|cookie|authorization)/i;

function rejectSecrets(value: unknown, path = 'payload'): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => rejectSecrets(item, `${path}[${index}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_PAYLOAD_KEYS.test(key)) {
        throw new Error(`${path}.${key} looks like a secret and must not travel through the queue`);
      }
      rejectSecrets(child, `${path}.${key}`);
    }
  }
}

export const createChangeRequestSchema = z.object({
  adAccountId: z.string().min(1),
  action: z
    .string()
    .min(3)
    .regex(/^[a-z_]+\.[a-z_]+$/, 'action must look like campaign.pause'),
  targetType: z.enum(['campaign', 'ad_group', 'ad', 'creative', 'audience', 'account']),
  targetId: z.string().min(1).optional(),
  payload: z.record(z.string(), z.unknown()),
  expectedImpact: z.record(z.string(), z.unknown()),
  reason: z.string().min(5).max(2000),
  source: z.enum(['human', 'rule', 'agent']),
  sourceRef: z.string().min(1).optional(),
  idempotencyKey: z.string().min(8).max(200).optional(),
});

export type CreateChangeRequestInput = z.infer<typeof createChangeRequestSchema>;

export const decideChangeRequestSchema = z.object({
  note: z.string().max(2000).optional(),
});

export const listChangeRequestsSchema = z.object({
  adAccountId: z.string().min(1).optional(),
  status: z
    .enum(['pending', 'approved', 'rejected', 'executing', 'executed', 'failed', 'canceled'])
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export { rejectSecrets };
