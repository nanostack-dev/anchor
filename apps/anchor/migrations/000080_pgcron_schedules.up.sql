SET LOCAL lock_timeout = '5s';

-- pgkit pgcron (github.com/nanostack-dev/pgkit/pgcron, schema.sql): one
-- persisted due time per named interval job, shared by every replica, so a
-- job such as the hourly SMTP integration verification runs on one replica
-- per interval. New jobs are due immediately; a successful run advances them.
CREATE TABLE IF NOT EXISTS pgcron_schedules (
    name TEXT PRIMARY KEY,
    next_run_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
