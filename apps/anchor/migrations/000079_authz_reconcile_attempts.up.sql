SET LOCAL lock_timeout = '5s';

-- When the sweeper last started a rebuild of the Product's store, whatever its
-- outcome. Due Products are taken in the order of this column, so a Product
-- whose rebuild keeps failing goes behind the others instead of being picked
-- at every sweep (reconciled_at only moves on success).
ALTER TABLE authz_stores ADD COLUMN reconcile_attempted_at TIMESTAMPTZ;
