package com.gymtracker.backend.service

import com.gymtracker.backend.web.dto.session.SessionExerciseRequestDto
import com.gymtracker.backend.web.dto.session.SessionRequestDto
import com.gymtracker.backend.web.dto.session.SessionSetRequestDto
import com.gymtracker.backend.web.dto.setting.ExerciseSettingsRequestDto
import com.gymtracker.backend.web.dto.team.CreateTeamSuggestionRequest
import com.gymtracker.backend.web.dto.team.ShareTrainingRequest
import com.gymtracker.backend.web.dto.team.SuggestionContent
import com.gymtracker.backend.web.dto.team.SuggestionReview
import com.gymtracker.backend.web.dto.team.TeamSuggestion
import com.gymtracker.backend.web.dto.team.TeamTraining
import com.gymtracker.backend.web.dto.team.TeamTrainingKind
import com.gymtracker.backend.web.dto.team.TrainingChange
import com.gymtracker.backend.web.dto.team.TrainingChangeField
import com.gymtracker.backend.web.dto.team.TrainingChangeField.*
import com.gymtracker.backend.web.dto.team.TrainingCopy
import com.gymtracker.backend.web.dto.team.TrainingSnapshot
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import tools.jackson.databind.json.JsonMapper
import java.security.MessageDigest
import java.time.OffsetDateTime
import java.util.HexFormat
import java.util.UUID

@Service
class TeamSuggestionService(
    private val jdbc: JdbcClient,
    private val json: JsonMapper,
    private val teams: TeamService,
    private val training: TeamTrainingService,
    private val changes: TrainingChanges,
    private val snapshots: TrainingSnapshots,
    private val programs: TrainingProgramService,
    private val sessions: WorkoutSessionService,
    private val settings: ExerciseSettingService
) {
    @Transactional(readOnly = true)
    fun list(email: String, teamId: UUID, trainingId: UUID): List<TeamSuggestion> {
        val userId = teams.requireMember(email, teamId)
        training.read(teamId, trainingId)
        return suggestionRows(teamId, trainingId, userId).query(SuggestionRow::class.java).list().filterNotNull()
            .map { it.dto(content(it)) }
    }

    @Transactional
    fun create(email: String, teamId: UUID, trainingId: UUID, request: CreateTeamSuggestionRequest): TeamSuggestion {
        val userId = teams.requireMember(email, teamId)
        val shared = training.read(teamId, trainingId)
        val change = request.change
        validateScope(shared.kind, change.field)
        val settingChange = change.field == SETTING || change.field == REMOVE_SETTING
        val reason = request.reason?.trim()?.ifEmpty { null }
        val content = if (settingChange) {
            val id = change.exerciseId ?: invalid("Select an exercise.")
            val exercise = shared.content.exercises[id] ?: invalid("Select a shared exercise.")
            val edit = changes.settings(exercise.settings, change)
            SuggestionContent(change, "${exercise.name} · ${edit.subject}", edit.before, edit.after, reason)
        } else {
            val newExercise = if (change.field == ADD_EXERCISE) {
                val id = change.exerciseId ?: invalid("Select an exercise.")
                snapshots.fromSource(email, ShareTrainingRequest(TeamTrainingKind.SETTINGS, id)).exercises
                    .getValue(id).copy(settings = emptyList())
            } else null
            val isSession = shared.kind == TeamTrainingKind.SESSION
            val setFields = changes.changedSetFields(shared.content, change, isSession)
            val edit = changes.apply(shared.content, change, isSession, newExercise, setFields)
            SuggestionContent(change, edit.subject, edit.before, edit.after, reason, newExercise, setFields)
        }
        if (content.before == content.after) invalid("Enter a change to the shared training.")
        val id = UUID.randomUUID()
        jdbc.sql(
            """
            INSERT INTO team_training_suggestions (team_id, training_id, id, author_id, content)
            VALUES (:teamId, :trainingId, :id, :authorId, CAST(:content AS jsonb))
            """
        ).param("teamId", teamId).param("trainingId", trainingId).param("id", id).param("authorId", userId)
            .param("content", json.writeValueAsString(content)).update()
        return row(teamId, trainingId, id, userId).dto(content)
    }

    private fun validateScope(kind: TeamTrainingKind, field: TrainingChangeField) {
        val applicable = when (kind) {
            TeamTrainingKind.PROGRAM -> true
            TeamTrainingKind.WORKOUT -> field !in setOf(TITLE, DETAILS, ADD_WORKOUT, REMOVE_WORKOUT)
            TeamTrainingKind.SESSION -> field !in setOf(ADD_WORKOUT, REMOVE_WORKOUT, WORKOUT_NAME, EXERCISE_NOTES)
            TeamTrainingKind.SETS -> field in setOf(SET, ADD_SET, REMOVE_SET, SETTING, REMOVE_SETTING, REST, EXERCISE_NOTES)
            TeamTrainingKind.SETTINGS -> field in setOf(SETTING, REMOVE_SETTING)
        }
        if (!applicable) invalid("Choose a change for this type of training.")
    }

    @Transactional(readOnly = true)
    fun review(email: String, teamId: UUID, trainingId: UUID, suggestionId: UUID): SuggestionReview {
        val userId = teams.requireMember(email, teamId)
        val shared = training.read(teamId, trainingId)
        val suggestion = row(teamId, trainingId, suggestionId, userId)
        if (suggestion.applied) conflict("You already applied this suggestion.")
        return prepare(email, teamId, userId, shared, content(suggestion), write = false).preview
    }

    @Transactional
    fun apply(email: String, teamId: UUID, trainingId: UUID, suggestionId: UUID, token: String) {
        val userId = teams.requireMember(email, teamId)
        val shared = training.read(teamId, trainingId)
        training.lockAccount(userId)
        val suggestion = row(teamId, trainingId, suggestionId, userId)
        if (suggestion.applied) return
        val change = prepare(email, teamId, userId, shared, content(suggestion), write = true)
        if (change.preview.token != token) conflict("Your training changed. Review the suggestion again.")
        change.save()
        jdbc.sql(
            """
            INSERT INTO team_suggestion_applications (team_id, training_id, suggestion_id, user_id, program_id, session_id)
            VALUES (:teamId, :trainingId, :suggestionId, :userId, :programId, :sessionId)
            """
        ).param("teamId", teamId).param("trainingId", trainingId).param("suggestionId", suggestionId).param("userId", userId)
            .param("programId", change.preview.copy?.programId).param("sessionId", change.preview.copy?.sessionId).update()
    }

    private fun prepare(
        email: String, teamId: UUID, userId: UUID, shared: TeamTraining, proposal: SuggestionContent, write: Boolean
    ): Pending {
        val change = proposal.change
        if (change.field == SETTING || change.field == REMOVE_SETTING) {
            val sourceId = requireNotNull(change.exerciseId)
            val info = shared.content.exercises.getValue(sourceId)
            val exerciseId = training.findPersonalExercise(teamId, userId, sourceId)
            val current = exerciseId?.let { settings.findAll(email, it).map { value -> value.input() } }.orEmpty()
            val edit = changes.settings(current, change)
            return Pending(preview(edit.before, edit.after, null, current)) {
                val id = exerciseId ?: training.personalExercise(email, teamId, userId, sourceId, info)
                settings.replace(email, id, ExerciseSettingsRequestDto(edit.settings))
            }
        }
        val copy = training.findCopy(teamId, shared.id, userId)
        val programId = copy?.programId ?: training.findSourceProgram(teamId, shared.id, userId)
        val sessionId = copy?.sessionId
        if (programId == null && sessionId == null) conflict("Make a personal copy of this training before you apply a suggestion.")
        val original = copy?.let { training.readSnapshot(it.originalCopy) } ?: shared.content
        val target = personalTarget(change, shared.content, original)
        val added = proposal.addedExercise
        val copyInfo = TrainingCopy(programId, sessionId)
        if (programId != null) {
            if (write) lockProgram(programId, userId)
            val program = programs.findById(email, programId)
            val current = snapshots.program(userId, program)
            val edit = changes.apply(current, target, false, added, proposal.setFields)
            return Pending(preview(edit.before, edit.after, copyInfo, current)) {
                val ids = added?.let {
                    val id = requireNotNull(target.exerciseId)
                    // Convert the shared ID only on the newly added exercise.
                    mapOf(id to training.personalExercise(email, teamId, userId, id, it))
                }.orEmpty()
                programs.update(email, programId, edit.snapshot.withNewExerciseId(ids).programInput(
                    keepIds = true, archived = program.archived
                ))
            }
        }
        val id = requireNotNull(sessionId)
        if (write) lockSession(id, userId)
        val session = sessions.findById(email, id)
        val current = snapshots.session(userId, session)
        val edit = changes.apply(current, target, true, added, proposal.setFields)
        return Pending(preview(edit.before, edit.after, copyInfo, current)) {
            val ids = added?.let {
                val id = requireNotNull(target.exerciseId)
                mapOf(id to training.personalExercise(email, teamId, userId, id, it))
            }.orEmpty()
            sessions.update(email, id, edit.snapshot.withNewExerciseId(ids).sessionInput())
        }
    }

    private fun personalTarget(change: TrainingChange, shared: TrainingSnapshot, copied: TrainingSnapshot): TrainingChange {
        if (change.workoutId == null) return change
        val position = shared.workouts.indexOfFirst { it.id == change.workoutId }
        val workout = copied.workouts.getOrNull(position) ?: conflict("This workout is missing from your copy.")
        if (change.exerciseEntryId == null) return change.copy(workoutId = workout.id)
        val originalEntries = shared.workouts[position].exercises.entries()
        val index = originalEntries.indexOfFirst { it.id == change.exerciseEntryId }
        val entry = workout.exercises.entries().getOrNull(index) ?: conflict("This exercise is missing from your copy.")
        if (change.setId == null) return change.copy(workoutId = workout.id, exerciseEntryId = entry.id)
        val setIndex = originalEntries[index].sets.indexOfFirst { it.id == change.setId }
        val set = entry.sets.getOrNull(setIndex) ?: conflict("This set is missing from your copy.")
        return change.copy(workoutId = workout.id, exerciseEntryId = entry.id, setId = set.id)
    }

    private fun TrainingSnapshot.withNewExerciseId(ids: Map<Long, Long>): TrainingSnapshot {
        if (ids.isEmpty()) return this
        return copy(workouts = workouts.map { workout ->
            workout.copy(exercises = workout.exercises.map { entry ->
                if (entry.id == 0L) entry.copy(exerciseId = ids.getValue(entry.exerciseId)) else entry
            })
        })
    }

    private fun TrainingSnapshot.sessionInput() = SessionRequestDto(
        name, description, workouts.single().exercises.map { exercise ->
            SessionExerciseRequestDto(
                id = exercise.id.takeIf { it > 0 }, supersetNext = exercise.supersetNext,
                restSeconds = exercise.restSeconds, exerciseId = exercise.exerciseId, clearRest = exercise.restSeconds == null,
                sets = exercise.sets.map { set ->
                    SessionSetRequestDto(
                        id = set.id.takeIf { it > 0 }, dropSet = set.dropSet, reps = set.reps, kg = set.kg,
                        completed = set.completed
                    )
                }
            )
        }
    )

    private fun lockProgram(programId: Long, userId: UUID) {
        jdbc.sql("SELECT id FROM training_programs WHERE id = :id AND user_id = :userId FOR UPDATE")
            .param("id", programId).param("userId", userId).query(Long::class.javaObjectType).optional()
            .orElseThrow { ResponseStatusException(HttpStatus.NOT_FOUND, "Program not found.") }
    }

    private fun lockSession(sessionId: Long, userId: UUID) {
        jdbc.sql("SELECT id FROM workout_sessions WHERE id = :id AND user_id = :userId FOR UPDATE")
            .param("id", sessionId).param("userId", userId).query(Long::class.javaObjectType).optional()
            .orElseThrow { ResponseStatusException(HttpStatus.NOT_FOUND, "Workout not found.") }
    }

    private fun preview(before: String, after: String, copy: TrainingCopy?, state: Any): SuggestionReview {
        val bytes = json.writeValueAsBytes(listOf(copy, state))
        val token = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))
        return SuggestionReview(before, after, token, copy)
    }

    private fun suggestionRows(teamId: UUID, trainingId: UUID, userId: UUID, id: UUID? = null): JdbcClient.StatementSpec {
        val filter = if (id == null) "" else "AND s.id = :id"
        val query = jdbc.sql(
            """
            SELECT s.id, s.created_at, author.username AS author, CAST(s.content AS text) AS content,
                   a.user_id IS NOT NULL AS applied
            FROM team_training_suggestions s
            JOIN users author ON author.id = s.author_id
            LEFT JOIN team_suggestion_applications a ON a.team_id = s.team_id AND a.training_id = s.training_id
                 AND a.suggestion_id = s.id AND a.user_id = :userId
            WHERE s.team_id = :teamId AND s.training_id = :trainingId $filter
            ORDER BY s.created_at DESC, s.id
            """
        ).param("teamId", teamId).param("trainingId", trainingId).param("userId", userId)
        return if (id == null) query else query.param("id", id)
    }

    private fun row(teamId: UUID, trainingId: UUID, id: UUID, userId: UUID): SuggestionRow =
        suggestionRows(teamId, trainingId, userId, id).query(SuggestionRow::class.java).optional()
            .orElseThrow { ResponseStatusException(HttpStatus.NOT_FOUND, "Suggestion not found.") }

    private fun content(row: SuggestionRow): SuggestionContent = json.readValue(row.content, SuggestionContent::class.java)

    private fun invalid(message: String): Nothing = throw ResponseStatusException(HttpStatus.BAD_REQUEST, message)
    private fun conflict(message: String): Nothing = throw ResponseStatusException(HttpStatus.CONFLICT, message)

    private data class Pending(val preview: SuggestionReview, val save: () -> Unit)

    private data class SuggestionRow(
        val id: UUID, val createdAt: OffsetDateTime, val author: String, val content: String, val applied: Boolean
    ) {
        fun dto(proposal: SuggestionContent) = TeamSuggestion(
            id, author, createdAt, proposal.subject, proposal.before, proposal.after, proposal.reason, applied
        )
    }
}
