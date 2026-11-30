-- A session copies the planned reps of each set into target_reps.
-- reps and kg stay empty until the user enters them. The session page
-- shows the target reps and the last-time values as hints.
ALTER TABLE session_sets ADD COLUMN target_reps INTEGER CHECK (target_reps >= 0);
