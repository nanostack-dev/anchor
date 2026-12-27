-- The usage history left out what a product had just reported: 000030 made its
-- three levels answer only with what their refresh policies had written, so a
-- report took hours to reach the hour level and up to a day or more to reach
-- the day level. Until then its history read as if nothing was reported.
--
-- Real-time aggregation joins the buckets a policy has not written yet, read
-- from the level below, to the ones it has. TimescaleDB accepts it on every
-- level of a cascade, the ones another level is built on included. The refresh
-- and retention policies stay as they are.
--
-- Each statement only replaces the definition of a view: no row is read or
-- written. Its exclusive lock is on the view, never on usage_observations, so
-- a report is accepted meanwhile.
SET LOCAL lock_timeout = '5s';

ALTER MATERIALIZED VIEW usage_observations_minute SET (timescaledb.materialized_only = false);
ALTER MATERIALIZED VIEW usage_observations_hour SET (timescaledb.materialized_only = false);
ALTER MATERIALIZED VIEW usage_observations_day SET (timescaledb.materialized_only = false);
