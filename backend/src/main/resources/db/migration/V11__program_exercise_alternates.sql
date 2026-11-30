-- An exercise slot of a program workout can have up to 2 alternates (B and C).
-- An alternate is a program_exercises row with parent_id set to the slot's main
-- row (A) and program_workout_id NULL. Its position is 1 for B and 2 for C.
-- A session uses one variant of each slot and rotates A, B, C, A.

ALTER TABLE program_exercises ALTER COLUMN program_workout_id DROP NOT NULL;

ALTER TABLE program_exercises
    ADD COLUMN parent_id BIGINT REFERENCES program_exercises (id) ON DELETE CASCADE;

ALTER TABLE program_exercises
    ADD CONSTRAINT program_exercises_slot_or_alternate
        CHECK ((program_workout_id IS NULL) <> (parent_id IS NULL));

ALTER TABLE program_exercises
    ADD CONSTRAINT program_exercises_alternate_position_unique UNIQUE (parent_id, position)
        DEFERRABLE INITIALLY DEFERRED;

-- The variant of the program slot that the session uses: 0 = A, 1 = B, 2 = C.
-- NULL when the slot has no alternates or the user added the exercise.
ALTER TABLE session_exercises
    ADD COLUMN variant INTEGER CHECK (variant BETWEEN 0 AND 2);
