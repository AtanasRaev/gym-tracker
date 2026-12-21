ALTER TABLE push_subscriptions ADD COLUMN team_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE push_subscriptions ADD COLUMN rest_enabled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE rest_push_deliveries (
    subscription_id UUID NOT NULL REFERENCES push_subscriptions (id) ON DELETE CASCADE,
    timer_id UUID NOT NULL,
    session_id BIGINT NOT NULL REFERENCES workout_sessions (id) ON DELETE CASCADE,
    revision UUID NOT NULL,
    due_at TIMESTAMPTZ NOT NULL,
    next_attempt_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (subscription_id, timer_id)
);

CREATE INDEX rest_push_deliveries_due_idx ON rest_push_deliveries (next_attempt_at);
CREATE INDEX rest_push_deliveries_session_idx ON rest_push_deliveries (session_id);
