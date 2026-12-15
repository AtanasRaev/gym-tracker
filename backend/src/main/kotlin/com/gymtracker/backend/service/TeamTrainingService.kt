package com.gymtracker.backend.service

import com.gymtracker.backend.database.repository.ExerciseRepository
import com.gymtracker.backend.web.dto.program.ProgramExerciseRequestDto
import com.gymtracker.backend.web.dto.program.ProgramRequestDto
import com.gymtracker.backend.web.dto.program.ProgramSetRequestDto
import com.gymtracker.backend.web.dto.program.ProgramWorkoutRequestDto
import com.gymtracker.backend.web.dto.session.SessionExerciseRequestDto
import com.gymtracker.backend.web.dto.session.SessionRequestDto
import com.gymtracker.backend.web.dto.session.SessionSetRequestDto
import com.gymtracker.backend.web.dto.session.StartSessionRequestDto
import com.gymtracker.backend.web.dto.setting.ExerciseSettingsRequestDto
import com.gymtracker.backend.web.dto.team.ShareTrainingRequest
import com.gymtracker.backend.web.dto.team.SharedExercise
import com.gymtracker.backend.web.dto.team.SharedExerciseInfo
import com.gymtracker.backend.web.dto.team.TeamTraining
import com.gymtracker.backend.web.dto.team.TeamTrainingKind
import com.gymtracker.backend.web.dto.team.TeamTrainingSummary
import com.gymtracker.backend.web.dto.team.TrainingCopy
import com.gymtracker.backend.web.dto.team.TrainingSnapshot
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import tools.jackson.databind.json.JsonMapper
import java.time.OffsetDateTime
import java.util.UUID

@Service
class TeamTrainingService(
    private val jdbc: JdbcClient,
    private val json: JsonMapper,
    private val teams: TeamService,
    private val snapshots: TrainingSnapshots,
    private val programs: TrainingProgramService,
    private val sessions: WorkoutSessionService,
    private val catalog: ExerciseRepository,
    private val exercises: ExerciseService,
    private val settings: ExerciseSettingService
) {
    @Transactional(readOnly = true)
    fun list(email: String, teamId: UUID): List<TeamTrainingSummary> {
        teams.requireMember(email, teamId)
        return jdbc.sql(
            """
            SELECT s.id, s.kind, s.content ->> 'name' AS name, u.username AS author, s.created_at,
                   (SELECT count(*) FROM team_training_suggestions p
                    WHERE p.team_id = s.team_id AND p.training_id = s.id) AS suggestion_count
            FROM team_training s
            JOIN users u ON u.id = s.author_id
            WHERE s.team_id = :teamId
            ORDER BY s.created_at DESC, s.id
            """
        ).param("teamId", teamId).query(TeamTrainingSummary::class.java).list().filterNotNull()
    }

    @Transactional(readOnly = true)
    fun get(email: String, teamId: UUID, trainingId: UUID): TeamTraining {
        teams.requireMember(email, teamId)
        return read(teamId, trainingId)
    }

    @Transactional
    fun share(email: String, teamId: UUID, request: ShareTrainingRequest): TeamTraining {
        val userId = teams.requireMember(email, teamId)
        val id = UUID.randomUUID()
        val content = snapshots.fromSource(email, request)
        val sourceProgramId = request.sourceId.takeIf {
            request.kind in setOf(TeamTrainingKind.PROGRAM, TeamTrainingKind.WORKOUT, TeamTrainingKind.SETS)
        }
        jdbc.sql(
            """
            INSERT INTO team_training (team_id, id, author_id, source_program_id, kind, content)
            VALUES (:teamId, :id, :authorId, :sourceProgramId, :kind, CAST(:content AS jsonb))
            """
        ).param("teamId", teamId).param("id", id).param("authorId", userId)
            .param("sourceProgramId", sourceProgramId)
            .param("kind", request.kind.name).param("content", json.writeValueAsString(content)).update()
        return read(teamId, id)
    }

    @Transactional
    fun copy(email: String, teamId: UUID, trainingId: UUID, includeSettings: Boolean): TrainingCopy {
        val userId = teams.requireMember(email, teamId)
        val shared = read(teamId, trainingId)
        lockAccount(userId)
        val existing = findCopy(teamId, trainingId, userId)
        if (existing != null) return TrainingCopy(existing.programId, existing.sessionId)

        val content = shared.content
        val exerciseIds = content.exercises.mapValues { (id, info) -> personalExercise(email, teamId, userId, id, info) }
        if (shared.kind == TeamTrainingKind.SETTINGS) {
            val (sourceId, info) = content.exercises.entries.single()
            copySettings(email, exerciseIds.getValue(sourceId), info, override = true)
            return TrainingCopy()
        }
        if (includeSettings) {
            content.exercises.forEach { (id, info) -> copySettings(email, exerciseIds.getValue(id), info, override = false) }
        }
        if (shared.kind == TeamTrainingKind.SESSION) {
            val session = sessions.start(email, StartSessionRequestDto(name = content.name))
            val saved = sessions.update(
                email, session.id,
                SessionRequestDto(
                    content.name, content.description,
                    content.workouts.single().exercises.map { entry ->
                        SessionExerciseRequestDto(
                            supersetNext = entry.supersetNext, restSeconds = entry.restSeconds,
                            exerciseId = exerciseIds.getValue(entry.exerciseId),
                            sets = entry.sets.map { SessionSetRequestDto(
                                dropSet = it.dropSet, reps = it.reps ?: it.targetReps, kg = it.kg
                            ) }
                        )
                    }
                )
            )
            val copy = TrainingCopy(sessionId = saved.id)
            storeCopy(teamId, trainingId, userId, copy, snapshots.session(userId, saved))
            return copy
        }
        val program = programs.create(email, content.programInput(exerciseIds = exerciseIds))
        val copy = TrainingCopy(programId = program.id)
        storeCopy(teamId, trainingId, userId, copy, snapshots.program(userId, program))
        return copy
    }

    internal fun read(teamId: UUID, trainingId: UUID): TeamTraining {
        val row = jdbc.sql(
            """
            SELECT s.id, s.kind, u.username AS author, s.created_at, CAST(s.content AS text) AS content
            FROM team_training s
            JOIN users u ON u.id = s.author_id
            WHERE s.team_id = :teamId AND s.id = :id
            """
        ).param("teamId", teamId).param("id", trainingId)
            .query(TrainingRow::class.java).optional()
            .orElseThrow { ResponseStatusException(HttpStatus.NOT_FOUND, "Shared training not found.") }
        return TeamTraining(row.id, row.kind, row.author, row.createdAt, readSnapshot(row.content))
    }

    internal fun findCopy(teamId: UUID, trainingId: UUID, userId: UUID): CopyRow? =
        jdbc.sql(
            """
            SELECT program_id, session_id, CAST(original_copy AS text) AS original_copy FROM team_training_copies
            WHERE team_id = :teamId AND training_id = :trainingId AND user_id = :userId
            """
        ).param("teamId", teamId).param("trainingId", trainingId).param("userId", userId)
            .query(CopyRow::class.java).optional().orElse(null)

    internal fun findSourceProgram(teamId: UUID, trainingId: UUID, userId: UUID): Long? =
        jdbc.sql(
            """
            SELECT s.source_program_id FROM team_training s
            JOIN training_programs p ON p.id = s.source_program_id AND p.user_id = :userId
            WHERE s.team_id = :teamId AND s.id = :trainingId AND s.author_id = :userId
            """
        ).param("teamId", teamId).param("trainingId", trainingId).param("userId", userId)
            .query(Long::class.javaObjectType).optional().orElse(null)

    internal fun readSnapshot(raw: String): TrainingSnapshot = json.readValue(raw, TrainingSnapshot::class.java)

    internal fun lockAccount(userId: UUID) {
        jdbc.sql("SELECT id FROM users WHERE id = :id FOR NO KEY UPDATE").param("id", userId)
            .query(UUID::class.java).single()
    }

    private fun storeCopy(teamId: UUID, trainingId: UUID, userId: UUID, copy: TrainingCopy, original: TrainingSnapshot) {
        jdbc.sql(
            """
            INSERT INTO team_training_copies (team_id, training_id, user_id, program_id, session_id, original_copy)
            VALUES (:teamId, :trainingId, :userId, :programId, :sessionId, CAST(:original AS jsonb))
            """
        ).param("teamId", teamId).param("trainingId", trainingId).param("userId", userId)
            .param("programId", copy.programId).param("sessionId", copy.sessionId)
            .param("original", json.writeValueAsString(original)).update()
    }

    internal fun personalExercise(email: String, teamId: UUID, userId: UUID, sourceId: Long, info: SharedExerciseInfo): Long {
        findPersonalExercise(teamId, userId, sourceId)?.let { return it }
        val custom = info.custom ?: throw ResponseStatusException(HttpStatus.CONFLICT, "This exercise is no longer available.")
        val copy = exercises.create(email, custom)
        jdbc.sql(
            """
            INSERT INTO team_custom_exercise_copies (team_id, user_id, source_id, exercise_id)
            VALUES (:teamId, :userId, :sourceId, :exerciseId)
            """
        ).param("teamId", teamId).param("userId", userId).param("sourceId", sourceId).param("exerciseId", copy.id).update()
        return copy.id
    }

    internal fun findPersonalExercise(teamId: UUID, userId: UUID, sourceId: Long): Long? {
        if (catalog.findVisible(sourceId, userId) != null) return sourceId
        return jdbc.sql(
            """
            SELECT exercise_id FROM team_custom_exercise_copies
            WHERE team_id = :teamId AND user_id = :userId AND source_id = :sourceId
            """
        ).param("teamId", teamId).param("userId", userId).param("sourceId", sourceId)
            .query(Long::class.javaObjectType).optional().orElse(null)
    }

    private fun copySettings(email: String, exerciseId: Long, info: SharedExerciseInfo, override: Boolean) {
        if (info.settings.isEmpty()) return
        val current = settings.findAll(email, exerciseId).map { it.input() }
        val currentByName = current.associateBy { it.name!!.lowercase() }
        val sharedByName = info.settings.associateBy { it.name!!.lowercase() }
        val merged = if (override) (currentByName + sharedByName).values.toList()
            else current + sharedByName.filterKeys { it !in currentByName }.values
        if (merged.size > 10) {
            throw ResponseStatusException(HttpStatus.CONFLICT, "The combined list has more than 10 settings for ${info.name}.")
        }
        if (current != merged) settings.replace(email, exerciseId, ExerciseSettingsRequestDto(merged))
    }

    private data class TrainingRow(
        val id: UUID,
        val kind: TeamTrainingKind,
        val author: String,
        val createdAt: OffsetDateTime,
        val content: String
    )

    internal data class CopyRow(val programId: Long?, val sessionId: Long?, val originalCopy: String)
}

internal fun TrainingSnapshot.programInput(
    keepIds: Boolean = false,
    archived: Boolean = false,
    exerciseIds: Map<Long, Long> = emptyMap()
): ProgramRequestDto = ProgramRequestDto(
    name = name,
    description = description,
    archived = archived,
    workouts = workouts.map { workout ->
        ProgramWorkoutRequestDto(
            id = workout.id.takeIf { keepIds && it > 0 },
            name = workout.name,
            exercises = workout.exercises.map { it.programInput(keepIds, exerciseIds) }
        )
    }
)

private fun SharedExercise.programInput(keepIds: Boolean, exerciseIds: Map<Long, Long>): ProgramExerciseRequestDto =
    ProgramExerciseRequestDto(
        id = id.takeIf { keepIds && it > 0 },
        exerciseId = exerciseIds[exerciseId] ?: exerciseId,
        restSeconds = restSeconds, notes = notes, supersetNext = supersetNext,
        sets = sets.map {
            ProgramSetRequestDto(
                id = it.id.takeIf { id -> keepIds && id > 0 },
                dropSet = it.dropSet, targetReps = it.targetReps, targetKg = it.kg
            )
        },
        alternates = alternates.map { it.programInput(keepIds, exerciseIds) }
    )
