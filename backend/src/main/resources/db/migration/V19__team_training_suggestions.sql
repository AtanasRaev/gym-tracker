CREATE TABLE team_training_suggestions (
    team_id UUID NOT NULL,
    training_id UUID NOT NULL,
    id UUID NOT NULL,
    author_id UUID NOT NULL REFERENCES users (id),
    content JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (team_id, training_id, id),
    FOREIGN KEY (team_id, training_id) REFERENCES team_training (team_id, id) ON DELETE CASCADE
);

CREATE TABLE team_suggestion_applications (
    team_id UUID NOT NULL,
    training_id UUID NOT NULL,
    suggestion_id UUID NOT NULL,
    user_id UUID NOT NULL,
    program_id BIGINT REFERENCES training_programs (id) ON DELETE CASCADE,
    session_id BIGINT REFERENCES workout_sessions (id) ON DELETE CASCADE,
    PRIMARY KEY (team_id, training_id, suggestion_id, user_id),
    FOREIGN KEY (team_id, training_id, suggestion_id)
        REFERENCES team_training_suggestions (team_id, training_id, id) ON DELETE CASCADE,
    FOREIGN KEY (team_id, user_id) REFERENCES team_members (team_id, user_id) ON DELETE CASCADE
);
