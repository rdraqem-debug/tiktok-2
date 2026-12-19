import { z } from 'zod';

export const triggerSchema = z.object({
  kind: z.enum(['tracking_event', 'booking_created', 'conversation_state', 'inbound_message', 'no_reply']),
  eventName: z.string().max(60).optional(),
  state: z.enum(['open', 'pending', 'closed']).optional(),
  hours: z.number().int().min(1).max(24 * 90).optional(),
});

export const stepSchema = z.object({
  kind: z.enum(['send_template', 'wait', 'branch', 'end']),
  config: z.record(z.string(), z.unknown()).default({}),
});

export const journeySchema = z.object({
  name: z.string().min(2).max(120),
  trigger: triggerSchema,
  steps: z.array(stepSchema).min(1).max(20),
  sendCapPerTick: z.number().int().min(1).max(500).optional(),
});

export const journeyStatusSchema = z.object({
  status: z.enum(['draft', 'active', 'paused', 'archived']),
});

export const tickSchema = z.object({
  dryRun: z.boolean().optional(),
  runLimit: z.number().int().min(1).max(500).optional(),
});
