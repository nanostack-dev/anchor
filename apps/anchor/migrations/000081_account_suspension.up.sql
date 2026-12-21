SET LOCAL lock_timeout = '5s';

-- Whether the organization may act: 'active' or 'suspended'. Access evaluation
-- refuses every member and API key of a suspended organization. Only the
-- suspend and reactivate routes change it; Go validates the value. The
-- constant default needs no table rewrite, and a replica of the previous
-- release that inserts without the column gets 'active'.
ALTER TABLE organizations ADD COLUMN status TEXT NOT NULL DEFAULT 'active';

-- Append-only record of every suspend and reactivate of a product user or an
-- organization: who (the platform user and the email address it had), when and
-- why. The subject has no foreign key, so the record outlives a deleted
-- subject; the product's delete takes its records.
CREATE TABLE suspension_records (
    id                     VARCHAR(255) PRIMARY KEY,
    product_id             VARCHAR(255) NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    subject_type           TEXT         NOT NULL,
    subject_id             VARCHAR(255) NOT NULL,
    action                 TEXT         NOT NULL,
    reason                 TEXT         NOT NULL,
    actor_platform_user_id VARCHAR(255) NOT NULL,
    actor_email            TEXT         NOT NULL,
    created_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- The latest record of a subject: the suspension a response shows.
CREATE INDEX idx_suspension_records_subject
    ON suspension_records (product_id, subject_type, subject_id, created_at DESC);
