import { ValidationError } from '@raqeem/shared';
import type { ZodType } from 'zod';

/** Validates a request body or query and throws our own error type. */
export function parseOrThrow<T>(schema: ZodType<T>, input: unknown, what: string): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError(`Invalid ${what}`, result.error.issues);
  }
  return result.data;
}
