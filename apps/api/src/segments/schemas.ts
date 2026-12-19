import { z } from 'zod';

const rule = z.object({
  field: z.string().min(1),
  op: z.enum(['eq', 'ne', 'gte', 'lte']),
  value: z.union([z.string(), z.number(), z.null()]).optional(),
});

const definition = z.object({ all: z.array(rule).min(1).max(20) });

export const createSegmentSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional(),
  definition,
});

export const updateSegmentSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(500).optional(),
  definition: definition.optional(),
});

export const previewSegmentSchema = z.object({
  definition,
  limit: z.number().int().min(1).max(100).optional(),
});

export const computeSegmentSchema = z.object({});
