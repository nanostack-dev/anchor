-- squawk-ignore ban-drop-column
ALTER TABLE authz_stores DROP COLUMN IF EXISTS reconcile_attempted_at;
