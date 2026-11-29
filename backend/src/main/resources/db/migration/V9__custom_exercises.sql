-- A custom exercise belongs to one user. Only that user sees it.
-- Catalog exercises (from the import) have no owner.
ALTER TABLE exercises ADD COLUMN owner_id UUID REFERENCES users (id) ON DELETE CASCADE;

CREATE INDEX exercises_owner_id_idx ON exercises (owner_id) WHERE owner_id IS NOT NULL;

-- When a user is deleted, the cascade above deletes their exercises.
-- The muscle and image rows of those exercises must go too, so these foreign keys cascade.
DO $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT c.conname, c.conrelid::regclass AS tbl, a.attname
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f'
          AND c.confrelid = 'exercises'::regclass
          AND c.conrelid IN (
              'exercise_primary_muscles'::regclass,
              'exercise_secondary_muscles'::regclass,
              'exercise_images'::regclass
          )
    LOOP
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
        EXECUTE format(
            'ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES exercises (id) ON DELETE CASCADE',
            r.tbl, r.conname, r.attname
        );
    END LOOP;
END $$;
