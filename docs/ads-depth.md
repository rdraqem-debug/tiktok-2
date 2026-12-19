# Patch 10 — ads manager depth

What this adds on top of the campaign builder (patch 09 + 0012_archive + the
cancel-pending-requests change):

1. **Duplicate** a campaign, an ad group or an ad. The copy is a new DRAFT with
   the same settings, targeting and creatives; a duplicated campaign keeps its
   ad groups and their ads, a duplicated group keeps its ads. Ads keep pointing
   at the same library asset, so no file is uploaded twice.
   `POST /accounts/:a/campaigns/:id/duplicate`, `/ad-groups/:id/duplicate`,
   `/ads/:id/duplicate`. Audit: `campaign.duplicated`, `adgroup.duplicated`,
   `ad.duplicated`, each naming what it copied.
2. **Edit after creation, through a change request.** A DRAFT is still edited in
   place (that is assembly). Anything past draft — READY, or a campaign that
   already lives on TikTok — turns an edit into a change request
   (`campaign.edit`, `adgroup.edit`, `ad.edit`) carrying the exact changes and
   the values they replace. On approval the same change is applied to the row by
   the internal-actions executor, with an audit row naming the request and the
   requester. A change that cannot be applied (target deleted) now marks the
   request `failed` with the reason instead of leaving it approved.
3. **Ad preview** — `AdPreview` renders the stored creative, copy, CTA and
   landing host as a 9:16 card, beside every ad and live inside the ad form.
4. **Creative library** — `creative_assets` holds each file once (upload as a
   data URL, or a link) with mime, byte size and pixel size read from the file
   header (PNG, JPEG, GIF, WebP; null when unknown, never guessed). The ad form
   picks an asset instead of uploading; a fresh upload inside an ad is also saved
   into the library. Listed on `/creatives` under ملفات الإبداعات.
   `GET/POST /accounts/:a/creative-assets`, `DELETE .../:id` archives.
5. **Figures per ad group and per ad** — `GET /accounts/:a/campaigns/:id` now
   returns `performance.groups` and `performance.ads` (spend, impressions,
   clicks, CTR, cost per result), read from `metric_snapshots` at those entity
   levels. A level with no rows returns `hasData: false` and the page says so
   rather than showing a zero it never measured.

## Migration

`0013_creative_library.sql` — additive and idempotent: creates
`creative_assets`, adds `ads.creative_asset_id`, and backfills every creative
already uploaded inside an ad into the library once (id `ca_<md5(ad id)>`).
Journal entry added to **both** `drizzle/_journal.json` and
`drizzle/meta/_journal.json` (the migrator reads `meta/`).

## Demo data (optional, live account only)

Live holds campaign-level metric rows only, so the per-group and per-ad columns
would read "لا أرقام على هذا المستوى بعد". To fill them with a demo split:

    DATABASE_URL=... node packages/db/src/split-demo-metrics.mjs

It splits each campaign-day value across that campaign's groups and each
group's share across its ads, deterministically, preserving the campaign total
exactly (checked: 17,906.39 campaign = 17,906.39 groups). It only touches
`entity_type` `ad_group`/`ad` rows of `demo`/`csv-import` campaigns, skips any
campaign that already has rows at those levels, and `--force` re-splits.

These are demo numbers, not TikTok figures; the page keeps the existing demo
provenance label.
