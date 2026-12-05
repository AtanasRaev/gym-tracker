-- A program plans only the number of sets. The user enters the reps and
-- the kg in the session. target_reps stays for the programs that have it,
-- but a new or saved set does not need it.
ALTER TABLE program_sets ALTER COLUMN target_reps DROP NOT NULL;
