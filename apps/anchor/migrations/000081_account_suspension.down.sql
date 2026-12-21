-- squawk-ignore ban-drop-table
DROP TABLE IF EXISTS suspension_records;
-- squawk-ignore ban-drop-column
ALTER TABLE organizations DROP COLUMN IF EXISTS status;
