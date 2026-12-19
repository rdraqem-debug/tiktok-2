import { z } from 'zod';

const definition = z
  .object({
    countries: z.array(z.string().min(2).max(2)).max(250).optional(),
    languages: z.array(z.string().min(2).max(10)).max(50).optional(),
    ageMin: z.number().int().min(13).max(65).optional(),
    ageMax: z.number().int().min(13).max(65).optional(),
    gender: z.enum(['all', 'male', 'female']).optional(),
    interests: z.array(z.string().min(1).max(120)).max(100).optional(),
    customerFileCount: z.number().int().min(0).optional(),
  })
  .strict();

const kind = z.enum(['custom', 'lookalike', 'exclusion']);

export const createAudienceSchema = z
  .object({
    name: z.string().min(1).max(160),
    kind,
    excluded: z.boolean().optional(),
    definition: definition.optional(),
  })
  .strict();

export const updateAudienceSchema = z
  .object({
    name: z.string().min(1).max(160).optional(),
    kind: kind.optional(),
    excluded: z.boolean().optional(),
    definition: definition.optional(),
  })
  .strict();

export const measuredSizeSchema = z
  .object({
    size: z.number().int().min(0).max(2_000_000_000),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();
