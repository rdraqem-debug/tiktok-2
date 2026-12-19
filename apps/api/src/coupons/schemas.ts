import { z } from 'zod';

const isoDate = z
  .string()
  .min(1)
  .refine((value) => !Number.isNaN(new Date(value).getTime()), 'must be an ISO date');

export const createCouponSchema = z
  .object({
    code: z
      .string()
      .min(3)
      .max(32)
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'letters, digits, dash or underscore'),
    name: z.string().min(1).max(120),
    kind: z.enum(['percent', 'fixed', 'free_item']),
    value: z.coerce.number().positive().max(1_000_000),
    freeItemName: z.string().min(1).max(120).optional(),
    minSpend: z.coerce.number().positive().optional(),
    market: z
      .string()
      .length(2)
      .regex(/^[A-Za-z]{2}$/, 'a two-letter country code')
      .optional(),
    customerRef: z.string().min(1).max(200).optional(),
    validFrom: isoDate.optional(),
    validUntil: isoDate.optional(),
    maxUses: z.coerce.number().int().positive().max(1_000_000).optional(),
    perCustomerLimit: z.coerce.number().int().positive().max(1000).optional(),
  })
  .refine(
    (value) => !value.validFrom || !value.validUntil || new Date(value.validFrom) < new Date(value.validUntil),
    { message: 'validFrom must be before validUntil', path: ['validUntil'] },
  )
  .refine((value) => value.kind !== 'free_item' || Boolean(value.freeItemName), {
    message: 'a free-item coupon names the item it gives away',
    path: ['freeItemName'],
  });

export type CreateCouponBody = z.infer<typeof createCouponSchema>;

export const createBookingSchema = z.object({
  reference: z.string().min(1).max(60),
  customerRef: z.string().min(1).max(200),
  market: z
    .string()
    .length(2)
    .regex(/^[A-Za-z]{2}$/, 'a two-letter country code'),
  subtotal: z.coerce.number().positive().max(10_000_000),
  currency: z.string().length(3).optional(),
});

export const redeemSchema = z.object({
  code: z.string().min(1).max(40),
  bookingId: z.string().min(1).max(80),
});

export const cancelBookingSchema = z.object({
  reason: z.string().max(300).optional(),
});

export const listLimitSchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).optional(),
});
