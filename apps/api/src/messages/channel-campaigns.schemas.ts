import { z } from 'zod';

export const channelCampaignSchema = z.object({
  name: z.string().min(2).max(120),
  templateId: z.string().min(3).max(80),
  audience: z.union([
    z.object({
      kind: z.literal('addresses'),
      channel: z.enum(['email', 'sms']),
      contactKeys: z.array(z.string().max(40)).max(500).optional(),
    }),
    // A materialised segment, pinned to the definition hash the campaign was
    // approved against. A definition that moved makes the send refuse.
    z.object({
      kind: z.literal('segment'),
      segmentId: z.string().min(1).max(80),
      definitionHash: z.string().min(16).max(80),
      membershipHash: z.string().min(16).max(80).optional(),
      memberCount: z.number().int().min(0).optional(),
      channel: z.enum(['email', 'sms']),
    }),
  ]),
  sendCap: z.number().int().min(1).max(100000).nullable().optional(),
  variables: z.record(z.string().max(40), z.string().max(2000)).optional(),
});

export const channelCampaignSendSchema = z.object({
  dryRun: z.boolean().optional(),
  limit: z.number().int().min(1).max(500).optional(),
});
