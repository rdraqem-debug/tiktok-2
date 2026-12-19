# Migration chain manifest (reviewed before any live repair)

Generated 2026-12-18T19:26:27Z on the app host. sha256 of each journal and migration file; these are the bytes the rehearsal used.

## Journals
- 692445541e79deebec4b50cb7df5848f66f05ddf1e0875697bedb56b5b15593d  meta/_journal.json
- 692445541e79deebec4b50cb7df5848f66f05ddf1e0875697bedb56b5b15593d  _journal.json

## Migrations
- 048503da1387143e857c5daddd0cb44824760114a245910738e6cf825ec9b2ff  0000_windy_titanium_man.sql
- de0981d5e436576a427add8bb2f3af1e13c141adaf6f018291e69fbe7f872edc  0001_timescale_hypertable.sql
- 2197710188d523ee00a5a6c476c34ae4d8622cb1e42f7ce3c96b141bad812d88  0002_parched_arachne.sql
- 1394cd68d289fbba5f55bf305183b487a8259cf6fd071837e3afb46ce21098ac  0003_ai_agents.sql
- 17c4dbd28481317a16c214334a09fe7ec1bb94f4874e5d6ccd22cf81d37f6eb8  0004_creatives_policy.sql
- d3e26e48beced398e9afb13743bb4a4dbbc95e85d44b50b211c22e4e3d8ce1c9  0005_coupons.sql
- 369c3c31185681af6ebd5e698aa3ed0bc82ed48ebdf22ccccab032607fe47482  0005_crm_connector.sql
- d35d1fb32f5cac2be1e324996142728453825103fc65adef568fc1a1a47e29b4  0006_import.sql
- c9ddc18ff98be623157d3fd544d132e73175855c92ee740b2a36c3b6588cdac5  0007_reporting.sql
- c773cf1251d822d21b94f5c7ac844e249e7dfd8adbba91c0f451164d3096a9f6  0008_whatsapp.sql
- f1329d9f037aacfc72178b48c4d7433ff0c4489dedc18469b9e21d524342b3c4  0009_metric_daily_grain.sql

## Repair tooling
- db273b180b03e1d74978b140754da02f02714b9fdad1d173e0d88883eed119c8  /root/repair.py
- e3b4909e76e99c14a0d84bf4b2ba7f165ad04f0737821089c359e9f083453bbc  /root/repair-insert.sql
- 03216506a93d3a35b949ed294e21fe4ecc952719454727e12acb8a2db4211237  /root/repair-rollback.sql

## Live bookkeeping rows at review time (id | hash | created_at)

- 1 | 048503da1387143e857c5daddd0cb44824760114a245910738e6cf825ec9b2ff | 1797607331552
- 2 | de0981d5e436576a427add8bb2f3af1e13c141adaf6f018291e69fbe7f872edc | 1797607333047
- 3 | 2197710188d523ee00a5a6c476c34ae4d8622cb1e42f7ce3c96b141bad812d88 | 1797607948156
- 4 | 1394cd68d289fbba5f55bf305183b487a8259cf6fd071837e3afb46ce21098ac | 1797611400000
