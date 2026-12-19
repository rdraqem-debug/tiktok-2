-- The ad-metric table is time-series data: it grows by one row per metric per
-- entity per sync. TimescaleDB partitions it into chunks by captured_at so a
-- date-range query reads one chunk instead of the whole history.
CREATE EXTENSION IF NOT EXISTS timescaledb;
--> statement-breakpoint
SELECT create_hypertable(
  'metric_snapshots',
  'captured_at',
  if_not_exists => TRUE,
  chunk_time_interval => INTERVAL '7 days'
);
