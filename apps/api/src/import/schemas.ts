import { z } from 'zod';

/** A CSV export travels as text: the page reads the file and posts its content. */
export const uploadSchema = z.object({
  filename: z.string().min(1).max(200),
  content: z.string().min(1).max(900_000),
});
