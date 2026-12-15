CREATE TABLE team_times (
    team_id UUID NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    id UUID NOT NULL,
    starts_at TIMESTAMPTZ NOT NULL,
    proposed_by UUID NOT NULL REFERENCES users (id),
    reason VARCHAR(500),
    PRIMARY KEY (team_id, id),
    UNIQUE (team_id, starts_at)
);

CREATE TABLE team_attendance (
    team_id UUID NOT NULL,
    time_id UUID NOT NULL,
    user_id UUID NOT NULL,
    PRIMARY KEY (team_id, time_id, user_id),
    FOREIGN KEY (team_id, time_id) REFERENCES team_times (team_id, id) ON DELETE CASCADE,
    FOREIGN KEY (team_id, user_id) REFERENCES team_members (team_id, user_id) ON DELETE CASCADE
);
