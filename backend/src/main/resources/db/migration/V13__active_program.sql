-- The active program is the one that the overview page uses to suggest the next
-- training day. A user has one active program or none.
ALTER TABLE training_programs ADD COLUMN active BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX training_programs_one_active_per_user
    ON training_programs (user_id) WHERE active;

-- Existing users: the program that they edited last, if it is not archived, becomes active
UPDATE training_programs p
SET active = TRUE
WHERE p.id = (
    SELECT last.id FROM training_programs last
    WHERE last.user_id = p.user_id AND NOT last.archived
    ORDER BY last.updated_at DESC, last.id DESC
    LIMIT 1
);
