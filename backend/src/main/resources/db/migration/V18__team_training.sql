CREATE TABLE team_training (
    team_id UUID NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    id UUID NOT NULL,
    author_id UUID NOT NULL REFERENCES users (id),
    source_program_id BIGINT REFERENCES training_programs (id) ON DELETE SET NULL,
    kind VARCHAR(20) NOT NULL CHECK (kind IN ('PROGRAM', 'WORKOUT', 'SESSION', 'SETTINGS', 'SETS')),
    content JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (team_id, id)
);

CREATE INDEX team_training_created_idx ON team_training (team_id, created_at DESC);

CREATE TABLE team_training_copies (
    team_id UUID NOT NULL,
    training_id UUID NOT NULL,
    user_id UUID NOT NULL,
    program_id BIGINT REFERENCES training_programs (id) ON DELETE CASCADE,
    session_id BIGINT REFERENCES workout_sessions (id) ON DELETE CASCADE,
    original_copy JSONB NOT NULL,
    PRIMARY KEY (team_id, training_id, user_id),
    FOREIGN KEY (team_id, training_id) REFERENCES team_training (team_id, id) ON DELETE CASCADE,
    FOREIGN KEY (team_id, user_id) REFERENCES team_members (team_id, user_id) ON DELETE CASCADE,
    CHECK ((program_id IS NULL) <> (session_id IS NULL))
);

CREATE TABLE team_custom_exercise_copies (
    team_id UUID NOT NULL,
    user_id UUID NOT NULL,
    source_id BIGINT NOT NULL,
    exercise_id BIGINT NOT NULL REFERENCES exercises (id) ON DELETE CASCADE,
    PRIMARY KEY (team_id, user_id, source_id),
    FOREIGN KEY (team_id, user_id) REFERENCES team_members (team_id, user_id) ON DELETE CASCADE
);
