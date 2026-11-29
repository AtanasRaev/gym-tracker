# Exercise import

Set DB_URL, DB_USERNAME, DB_PASSWORD, CLOUDINARY_CLOUD_NAME,
CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in the process environment.

## Automatic seeding on startup

When the server is ready and no free-exercise-db exercises exist yet, it runs
the import on a background thread. Startup is not blocked, and a failed import
only logs; the server keeps running. Disable with
`--exercise-import.on-startup=false`. Seeding runs only once: after a partial
import, use the command below to fill in what is missing.

## One-off command

After building the boot JAR, run:

```sh
java -jar build/libs/backend-0.0.1-SNAPSHOT.jar --exercise-import.enabled=true --server.port=0
```

The command exits with 0 on success, 2 on partial failure, and 1 on fatal
failure or concurrent execution. The import is idempotent: re-running updates
existing exercises and only uploads missing images; deterministic public IDs and
overwrite=false prevent duplicate assets. A PostgreSQL session advisory lock
keeps concurrent imports (several instances, or the seeder and the command)
from overlapping.

## Migrations

On an empty database, Flyway creates the base schema with V1 and then applies
the later migrations automatically at startup. No manual schema import is needed.
Previously applied migrations must remain unchanged. Existing installations with
the original schema but no Flyway history must be baselined at version 1 before
running V2; a baseline records the version and does not create missing tables.
V3 rejects duplicate external identities rather than deleting data. V4 replaces
the equipment and exercise_equipment tables with an enum column
exercises.equipment and adds exercises.force. It fails if any exercise has more
than one equipment row or an equipment name outside the known list.
V7 replaces the V1 training tables (training_programs, workouts,
workout_exercises and set_exercises) with separate plan tables and log tables.
It fails if one of the old tables contains a row.
V8 adds user_exercise_settings: the machine settings that a user saves for an
exercise, for example a seat position or a backrest angle.
V9 adds exercises.owner_id for custom exercises. A custom exercise belongs to
one user, and only that user can see it. Catalog exercises have no owner, so
the import does not change. V9 also makes the muscle and image rows of an
exercise cascade when the exercise is deleted.
