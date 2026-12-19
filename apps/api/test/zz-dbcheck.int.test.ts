import { expect, it } from "vitest";
import { createDb } from "@raqeem/db";
it("connects", async () => {
  const h = createDb(process.env.TEST_DATABASE_URL!);
  const r = await h.sql`select 1 as x`;
  expect(Number(r[0]?.x)).toBe(1);
  await h.close();
});
