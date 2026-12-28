-- all_events makes an endpoint follow the whole catalog, event types added
-- later included. events_json keeps the list of the day it was saved, which
-- the version before this one still reads.
ALTER TABLE product_event_endpoint_configs
    ADD COLUMN all_events BOOLEAN NOT NULL DEFAULT FALSE;
