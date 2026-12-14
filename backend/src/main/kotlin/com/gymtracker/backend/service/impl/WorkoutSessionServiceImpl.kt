package com.gymtracker.backend.service.impl

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.SessionExercise
import com.gymtracker.backend.database.model.SessionSet
import com.gymtracker.backend.database.model.WorkoutSession
import com.gymtracker.backend.database.repository.ExerciseRepository
import com.gymtracker.backend.database.repository.ProgramWorkoutRepository
import com.gymtracker.backend.database.repository.SessionExerciseRepository
import com.gymtracker.backend.database.repository.UserEntityRepository
import com.gymtracker.backend.database.repository.UserExerciseSettingRepository
import com.gymtracker.backend.database.repository.WorkoutSessionRepository
import com.gymtracker.backend.exception.FieldException
import com.gymtracker.backend.service.WorkoutSessionService
import com.gymtracker.backend.service.requireByEmail
import com.gymtracker.backend.web.dto.session.PreviousExerciseDto
import com.gymtracker.backend.web.dto.session.PreviousSetDto
import com.gymtracker.backend.web.dto.session.SessionExerciseRequestDto
import com.gymtracker.backend.web.dto.session.SessionExerciseResponseDto
import com.gymtracker.backend.web.dto.session.SessionRequestDto
import com.gymtracker.backend.web.dto.session.SessionResponseDto
import com.gymtracker.backend.web.dto.session.SessionSetRequestDto
import com.gymtracker.backend.web.dto.session.SessionSetResponseDto
import com.gymtracker.backend.web.dto.session.SessionSummaryDto
import com.gymtracker.backend.web.dto.session.StartSessionRequestDto
import com.gymtracker.backend.web.dto.setting.ExerciseSettingResponseDto
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import java.time.Instant
import java.util.UUID

@Service
class WorkoutSessionServiceImpl(
    private val sessionRepository: WorkoutSessionRepository,
    private val sessionExerciseRepository: SessionExerciseRepository,
    private val programWorkoutRepository: ProgramWorkoutRepository,
    private val userRepository: UserEntityRepository,
    private val exerciseRepository: ExerciseRepository,
    private val settingRepository: UserExerciseSettingRepository
) : WorkoutSessionService {

    @Transactional(readOnly = true)
    override fun findAll(email: String): List<SessionSummaryDto> {
        val user = userRepository.requireByEmail(email)
        return sessionRepository.findAllByUserIdOrderByStartedAtDesc(user.id).map { it.toSummaryDto() }
    }

    @Transactional(readOnly = true)
    override fun findById(email: String, id: Long): SessionResponseDto =
        findOwned(email, id).toResponseDto()

    @Transactional
    override fun start(email: String, request: StartSessionRequestDto): SessionResponseDto {
        val user = userRepository.requireByEmail(email)
        val workout = request.programWorkoutId?.let {
            programWorkoutRepository.findByIdAndProgramUserId(it, user.id)
                ?: throw FieldException(HttpStatus.BAD_REQUEST, "programWorkoutId", "This workout does not exist.")
        }
        val slots = workout?.exercises.orEmpty()
        val slotsById = slots.associateBy { it.id }
        for ((slotId, selection) in request.variantSelections) {
            val variants = slotsById[slotId]?.variants.orEmpty()
            if (variants.size < 2 || variants.none { it.id == selection.variantId && it.exercise.id == selection.exerciseId }) {
                throw FieldException(HttpStatus.BAD_REQUEST, "variantSelections", "The workout changed. Reload the page and select the exercise again.")
            }
        }
        val name = request.name?.trim()?.ifEmpty { null } ?: workout?.name ?: "Workout"
        val session = WorkoutSession(user = user, programWorkout = workout, name = name)

        // Copy the plan. Later changes to the program do not change this session.
        // reps and kg stay empty: the user enters the values of the workout.
        val lastExerciseIds = workout
            ?.let { sessionRepository.findFirstByUserIdAndProgramWorkoutIdAndFinishedAtIsNotNullOrderByStartedAtDesc(user.id, it.id!!) }
            ?.exercises?.map { it.exercise.id!! }?.toSet()
            .orEmpty()
        slots.forEach { slot ->
            val variants = slot.variants
            val selectedId = request.variantSelections[slot.id!!]?.variantId
            val variant = if (selectedId == null) {
                nextVariant(variants.map { it.exercise.id!! }, lastExerciseIds)
            } else {
                variants.indexOfFirst { it.id == selectedId }
            }
            val planned = variants[variant]
            val exercise = SessionExercise(
                session = session,
                exercise = planned.exercise,
                position = slot.position,
                variant = if (variants.size > 1) variant else null
            )
            planned.sets.forEach { set ->
                exercise.sets += SessionSet(
                    sessionExercise = exercise,
                    position = set.position,
                    targetReps = set.targetReps
                )
            }
            session.exercises += exercise
        }
        return sessionRepository.saveAndFlush(session).toResponseDto()
    }

    @Transactional
    override fun update(email: String, id: Long, request: SessionRequestDto): SessionResponseDto {
        val session = findOwned(email, id)
        val exercises = loadExercises(request, session.user.id)
        val now = Instant.now()
        session.name = request.name!!.trim()
        session.notes = request.notes?.trim()?.ifEmpty { null }

        syncChildren(
            current = session.exercises,
            requested = request.exercises,
            path = "exercises",
            owner = "session",
            idOf = { it.id },
            requestIdOf = { it.id },
            create = { r, i -> SessionExercise(session = session, exercise = exercises.getValue(r.exerciseId!!), position = i) },
            update = { exercise, r, i, path -> applyExercise(exercise, r, i, path, exercises, now) }
        )
        return sessionRepository.saveAndFlush(session).toResponseDto()
    }

    @Transactional
    override fun finish(email: String, id: Long): SessionResponseDto {
        val session = findOwned(email, id)
        // A second call keeps the first finish time
        if (session.finishedAt == null) session.finishedAt = Instant.now()
        return sessionRepository.saveAndFlush(session).toResponseDto()
    }

    @Transactional
    override fun delete(email: String, id: Long) {
        sessionRepository.delete(findOwned(email, id))
    }

    private fun findOwned(email: String, id: Long): WorkoutSession {
        val user = userRepository.requireByEmail(email)
        return sessionRepository.findByIdAndUserId(id, user.id)
            ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "Session not found.")
    }

    private fun applyExercise(
        sessionExercise: SessionExercise,
        request: SessionExerciseRequestDto,
        position: Int,
        path: String,
        exercises: Map<Long, Exercise>,
        now: Instant
    ) {
        sessionExercise.exercise = exercises.getValue(request.exerciseId!!)
        sessionExercise.position = position
        syncChildren(
            current = sessionExercise.sets,
            requested = request.sets,
            path = "$path.sets",
            owner = "exercise",
            idOf = { it.id },
            requestIdOf = { it.id },
            create = { _, i -> SessionSet(sessionExercise = sessionExercise, position = i) },
            update = { set, r, i, p -> applySet(set, r, i, p, now) }
        )
    }

    private fun applySet(set: SessionSet, request: SessionSetRequestDto, position: Int, path: String, now: Instant) {
        if (request.completed) {
            if (request.reps == null) throw FieldException(HttpStatus.BAD_REQUEST, "$path.reps", "Enter the reps to complete the set.")
            if (request.kg == null) throw FieldException(HttpStatus.BAD_REQUEST, "$path.kg", "Enter the weight to complete the set. Use 0 for bodyweight.")
        }
        set.position = position
        set.reps = request.reps
        set.kg = request.kg
        // Keep the first completion time when the client sends the set again
        set.completedAt = if (request.completed) set.completedAt ?: now else null
    }

    /** Rejects the IDs that do not exist and the custom exercises of other users. */
    private fun loadExercises(request: SessionRequestDto, userId: UUID): Map<Long, Exercise> {
        val ids = request.exercises.mapNotNull { it.exerciseId }.toSet()
        val found = exerciseRepository.findAllVisible(ids, userId).associateBy { it.id!! }
        request.exercises.forEachIndexed { i, e ->
            if (e.exerciseId !in found) {
                throw FieldException(HttpStatus.BAD_REQUEST, "exercises[$i].exerciseId", "This exercise does not exist.")
            }
        }
        return found
    }

    private fun WorkoutSession.toResponseDto(): SessionResponseDto {
        val exerciseIds = exercises.map { it.exercise.id!! }.toSet()
        val previous = findPrevious(this, exerciseIds)
        val settings = if (exerciseIds.isEmpty()) emptyMap() else settingRepository
            .findAllByUserIdAndExerciseIdInOrderByPosition(user.id, exerciseIds)
            .groupBy({ it.exercise.id!! }) {
                ExerciseSettingResponseDto(id = it.id!!, name = it.name, value = it.value, unit = it.unit, position = it.position)
            }

        return SessionResponseDto(
            id = id!!,
            name = name,
            programWorkoutId = programWorkout?.id,
            startedAt = startedAt,
            finishedAt = finishedAt,
            notes = notes,
            exercises = exercises.map { e ->
                val exerciseId = e.exercise.id!!
                SessionExerciseResponseDto(
                    id = e.id!!,
                    exerciseId = exerciseId,
                    exerciseName = e.exercise.name,
                    position = e.position,
                    variant = e.variant,
                    sets = e.sets.map { s ->
                        SessionSetResponseDto(
                            id = s.id!!,
                            position = s.position,
                            targetReps = s.targetReps,
                            reps = s.reps,
                            kg = s.kg,
                            completed = s.completedAt != null,
                            completedAt = s.completedAt
                        )
                    },
                    previous = previous[exerciseId],
                    settings = settings[exerciseId].orEmpty()
                )
            }
        )
    }

    /**
     * The variant after the one in the last session of the same workout: A, B, C, then A again.
     * Variant A when the last session has none of the variants.
     */
    private fun nextVariant(variantExerciseIds: List<Long>, lastExerciseIds: Set<Long>): Int {
        val last = variantExerciseIds.indexOfLast { it in lastExerciseIds }
        return if (last < 0) 0 else (last + 1) % variantExerciseIds.size
    }

    /** The last time the user did each exercise, before this session started. */
    private fun findPrevious(session: WorkoutSession, exerciseIds: Set<Long>): Map<Long, PreviousExerciseDto> {
        if (exerciseIds.isEmpty()) return emptyMap()
        val ids = sessionExerciseRepository.findLatestIdsBefore(session.user.id, exerciseIds, session.startedAt)
        if (ids.isEmpty()) return emptyMap()
        return sessionExerciseRepository.findAllById(ids).associate { e ->
            e.exercise.id!! to PreviousExerciseDto(
                sessionId = e.session.id!!,
                sessionName = e.session.name,
                finishedAt = e.session.finishedAt!!,
                sets = e.sets.filter { it.completedAt != null }.map { PreviousSetDto(reps = it.reps!!, kg = it.kg!!) }
            )
        }
    }
}
