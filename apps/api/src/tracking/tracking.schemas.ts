import { z } from 'zod';

/** Bounded on purpose: the public endpoint is treated as hostile input. */
export const publicEventSchema = z.object({
  event: z.string().min(2).max(40),
  eventId: z.string().max(120).optional(),
  occurredAt: z.string().max(40).optional(),
  url: z.string().max(2000).optional(),
  referrer: z.string().max(2000).optional(),
  ctwaClid: z.string().max(400).optional(),
  ttclid: z.string().max(400).optional(),
  phone: z.string().max(40).optional(),
  email: z.string().max(200).optional(),
  campaignId: z.string().max(120).optional(),
  adGroupId: z.string().max(120).optional(),
  adId: z.string().max(120).optional(),
  value: z.number().finite().nonnegative().optional(),
  currency: z.string().max(8).optional(),
});

export const siteSchema = z.object({
  name: z.string().min(2).max(120),
  allowedOrigins: z.array(z.string().url().max(300)).max(20).default([]),
});

export const eventQuerySchema = z.object({
  eventName: z.string().max(40).optional(),
  matched: z.enum(['yes', 'no']).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
