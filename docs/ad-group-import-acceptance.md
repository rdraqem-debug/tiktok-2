# Ad-group imports: acceptance cases

For whoever owns `apps/api/src/import`. Written by the analytics side, which reads
whatever these imports write. Every case below is a behaviour the report depends
on; the analytics invariants it protects are listed first so the reasons are
clear, then the cases.

## What the reader guarantees (already true, tested)

- `selectDailyGrain` in `packages/reporting` picks **one grain per day**. A day
  with campaign rows is answered by campaign rows only; a day with no campaign
  rows falls back to its ad-group rows. Overlapping exports therefore cannot
  double count, and a day only one grain covers is not lost.
- Reach and frequency are **never summed**. They are marked `non-additive` in
  `packages/reporting/src/metrics.ts`, `addValues` skips them, and period totals
  report `null` for them.
- A rate with a zero denominator is `null`, not `0`.

## What the importer must satisfy

**AC-1 Grain is decided per file, once.** A file whose ad-group column is present
and non-empty for at least one row is an ad-group file; otherwise it is a
campaign file. One file writes one grain. Never write both grains from two
independent parses of the same file.

**AC-2 Campaign rows from an ad-group file are the sum of that file's own
ad-group rows.** Same transaction, same batch id. That is what lets the campaign
tab and the daily totals stay populated without a second, differently parsed
source of the same money.

**AC-3 No double count on overlapping files.** Importing a campaign export for
01–05 and an ad-group export for 01–10 must leave the period total equal to the
ad-group export's own total for 06–10 plus the campaign export's for 01–05, with
no day counted twice. The reader enforces this by grain-per-day; the importer
must not defeat it by writing campaign rows for days it only has ad-group rows
for, or the reverse.

**AC-4 Fuller data is never replaced by partial data.** A re-import that carries
fewer metrics or fewer days for a day that already holds more must not delete the
richer rows. Concretely: a file with spend only must not erase impressions and
clicks imported earlier for the same campaign-day-metric grain; a refusal reason
must say what was kept.

**AC-5 Re-importing the same file is idempotent.** Same rows, same values, no
duplicate batches, totals unchanged. (The campaign path already behaves this way;
the ad-group path must match.)

**AC-6 Non-additive metrics are stored per row and never aggregated on write.**
Reach and frequency land as their own `metric_snapshots` rows at the grain the
file states. The importer must not compute or store a summed reach for a parent
grain.

**AC-7 Derived metrics are not stored as facts.** CTR, CPC, CPM and cost per
conversion are computed by the reader from stored counters. If the file carries
them, they are recognised and ignored (listed in the preview's ignored columns),
not written as metric rows that could later be summed with counters.

**AC-8 The grain is recorded on the batch.** `import_batches` names the grain
(`campaign` / `ad_group`) and the ad-group rows created, so the history says
which level a file landed at and a re-import replaces the same grain.

**AC-9 A refusal never half-writes.** Rows rejected for a bad date or a bad spend
leave no partial metric rows for that row, and the batch reports accepted and
refused counts that add up to the file's data rows.

**AC-10 A ratio is never computed across mismatched coverage.** Derived ratios
(CTR, CPC, CPM, cost per conversion) must divide metrics from the same
population. If a campaign-day has spend from the campaign row and clicks from a
subset of its groups, or its group rows cover fewer groups than the campaign
has, the report marks that campaign-day unsafe and shows the ratios as "—"
rather than a number built from two different populations. The importer must
state the grain and the group set honestly so this check can work: one grain per
file, and a group file that names every group it contains.

**AC-11 The empty state stays truthful until this is proven.** The analytics
screen keeps saying "no ad-group rows" for accounts that have none. No demo or
backfill may populate ad-group rows to make the tab look alive; the tab turns
real only when a real file or the sync writes those rows.

## Cases worth automating first

1. Ad-group file, 2 days, 2 groups each: 8 metric rows, campaign rows equal the
   per-day sum, totals match the file.
2. Campaign file covering days 1–5, then ad-group file covering days 1–10: total
   equals days 1–5 from campaign rows plus 6–10 from ad-group rows.
3. Ad-group file, then the same file again: no new rows, no changed totals.
4. Ad-group file with spend only, after a campaign file with all metrics: the
   earlier impressions and clicks survive.
5. Ad-group file with a blank ad-group column on one row: that row is refused
   with a reason, not silently written at campaign grain.
6. File carrying CTR and CPC columns: preview lists them as ignored, and no
   `ctr`/`cpc` rows appear in `metric_snapshots`.
7. File with reach and frequency: stored at ad-group grain, and the report's
   period totals for both stay empty.
8. Ad-group file covering only one of a campaign's two groups: the report marks
   that campaign-day unsafe and its CTR/CPC/cost per conversion read "—", while
   the counters (spend, clicks) still show.
9. Ad-group file covering both groups: the same ratios compute normally, and a
   test proves the two cases differ.
