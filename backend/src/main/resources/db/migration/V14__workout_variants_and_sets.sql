ALTER TABLE program_exercises ADD COLUMN superset_next BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE program_sets ADD COLUMN drop_set BOOLEAN NOT NULL DEFAULT FALSE;

-- Keep each variant with its own sets. The slot ID remains after a program edit or deletion.
ALTER TABLE session_exercises
    ADD COLUMN slot_id BIGINT,
    ADD COLUMN selected BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN rest_seconds INTEGER CHECK (rest_seconds BETWEEN 0 AND 3600),
    ADD COLUMN superset_next BOOLEAN NOT NULL DEFAULT FALSE,
    ADD CONSTRAINT session_variant_unique UNIQUE (session_id, slot_id, variant);
ALTER TABLE session_sets ADD COLUMN drop_set BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX session_sets_completed_idx ON session_sets (session_exercise_id) WHERE completed_at IS NOT NULL;
