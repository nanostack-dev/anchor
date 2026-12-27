SET LOCAL lock_timeout = '5s';

ALTER MATERIALIZED VIEW usage_observations_day SET (timescaledb.materialized_only = true);
ALTER MATERIALIZED VIEW usage_observations_hour SET (timescaledb.materialized_only = true);
ALTER MATERIALIZED VIEW usage_observations_minute SET (timescaledb.materialized_only = true);
