CREATE TABLE push_subscriptions (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    endpoint VARCHAR(2048) NOT NULL UNIQUE,
    p256dh VARCHAR(87) NOT NULL,
    auth VARCHAR(22) NOT NULL
);

CREATE INDEX push_subscriptions_user_id_idx ON push_subscriptions (user_id);

CREATE TABLE team_time_push_deliveries (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    team_id UUID NOT NULL,
    time_id UUID NOT NULL,
    subscription_id UUID NOT NULL REFERENCES push_subscriptions (id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '1 hour'),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (team_id, time_id) REFERENCES team_times (team_id, id) ON DELETE CASCADE,
    UNIQUE (subscription_id, team_id, time_id)
);

CREATE INDEX team_time_push_deliveries_due_idx ON team_time_push_deliveries (next_attempt_at, id);
CREATE INDEX team_time_push_deliveries_time_idx ON team_time_push_deliveries (team_id, time_id);
