# Audiences: nullable size, and what a rollback costs

`0010_audience_definitions` makes `audiences.size` nullable and drops its default,
because a definition nobody measured has no size. This note records what that
changes for readers, and what has to happen before the new image is reverted.

## Who reads `audiences.size`

- `GET /accounts/:id/audiences` (reporting.service `listAudiences`) selects every
  column and orders by size. Ordering is now `size desc nulls last`, so unmeasured
  drafts sink to the bottom instead of floating to the top on a null.
- `/audiences` page: renders the measured column only from a recorded observation.
  A stored value on a non-local row is shown in its own column, labelled
  "قيمة تاريخية غير موثّقة" or "قيمة مثال من البذرة", never as a measurement.
- `internal-actions.service` still inserts `size: payload.size ?? 0` for audiences
  it creates; 0 stays a legal stored value there. No change needed.
- Agent read tools map the audience entity to the table and return rows as-is; a
  null size travels as null and no arithmetic is done on it.

## The rollback case

The image built before this change renders `audience.size.toLocaleString()`
without a null check. If a user creates a draft (null size) under the new image
and the deployment is then reverted to the old one, `/audiences` throws on that
row and the page returns a 500. Nothing is corrupted; the page simply cannot
render a null.

Two ways out, either is enough:

1. Keep the page fix in the rollback set. The web image is the only reader that
   breaks, and the new page reads old rows fine.
2. Before reverting, give the null rows a number the old page can render:

   ```sql
   update audiences set size = 0 where size is null;
   ```

   That records a zero that was never measured, so it should be paired with
   deleting the drafts instead when they are throwaway:

   ```sql
   delete from audiences where origin = 'local' and size is null;
   ```

   Their audit rows stay: `audit_events` is append-only and is not touched by
   either statement.

## What is safe either way

- The column change is additive and backwards compatible: old code that selects
  the table still works, it just receives null where nothing was measured.
- Existing rows keep their values. The migration does not rewrite any size.
- `origin` classifies only identifiable fixture rows (`aud_1`..`aud_6` on the
  demo account) as `demo_seed`; everything else becomes `unknown_legacy`. No row
  is marked `synced`, because no TikTok audience sync has ever run.
