package com.gymtracker.backend.service.impl

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.ProgramExercise
import com.gymtracker.backend.database.model.ProgramSet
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
import org.springframework.data.domain.Pageable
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
        return sessionRepository.summaries(user.id, false, Pageable.unpaged())
    }

    @Transactional(readOnly = true)
    override fun findById(email: String, id: Long): SessionResponseDto =
        findOwned(email, id, write = false).toResponseDto()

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
        val lastSelections = workout?.takeIf { slots.any { slot -> slot.alternates.isNotEmpty() } }
            ?.let { sessionRepository.findFirstByUserIdAndProgramWorkoutIdAndFinishedAtIsNotNullOrderByStartedAtDesc(user.id, it.id!!) }
            ?.exercises.orEmpty().filter { it.selected && it.variant != null }
        slots.forEach { slot ->
            val variants = slot.variants
            val selectedId = request.variantSelections[slot.id!!]?.variantId
            val variant = if (selectedId == null) {
                val last = lastSelections.firstOrNull { it.slotId == slot.id }
                    // Older sessions have the position but no slot ID.
                    ?: lastSelections.firstOrNull { it.slotId == null && it.position == slot.position }
                val previous = variants.indexOfFirst { it.exercise.id == last?.exercise?.id }
                (previous + 1) % variants.size
            } else {
                variants.indexOfFirst { it.id == selectedId }
            }
            // Copy all options so later plan edits cannot change the workout.
            variants.indices.sortedBy { it != variant }.forEach { index ->
                val planned = variants[index]
                val exercise = SessionExercise(
                    session = session,
                    exercise = planned.exercise,
                    position = session.exercises.size,
                    slotId = slot.id.takeIf { variants.size > 1 },
                    selected = index == variant,
                    restSeconds = planned.restSeconds,
                    supersetNext = slot.supersetNext,
                    variant = index.takeIf { variants.size > 1 }
                )
                planned.sets.forEach { set ->
                    exercise.sets += SessionSet(
                        sessionExercise = exercise,
                        position = set.position,
                        dropSet = set.dropSet,
                        targetReps = set.targetReps
                    )
                }
                session.exercises += exercise
            }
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
            create = { r, i -> SessionExercise(session = session, added = true, exercise = exercises.getValue(r.exerciseId!!), position = i) },
            update = { exercise, r, i, path -> applyExercise(exercise, r, i, path, exercises, now) }
        )
        val groups = session.exercises.filter { it.slotId != null }.groupBy { it.slotId }
        if (groups.values.any { group -> group.count { it.selected } != 1 }) {
            throw FieldException(HttpStatus.BAD_REQUEST, "exercises", "Select one variant for each exercise.")
        }
        val slots = session.exercises.filter { it.selected }
        if (slots.size > 30 || slots.lastOrNull()?.supersetNext == true) {
            throw FieldException(HttpStatus.BAD_REQUEST, "exercises", "Use up to 30 exercises and check the last superset.")
        }
        return sessionRepository.saveAndFlush(session).toResponseDto()
    }

    @Transactional
    override fun finish(email: String, id: Long, addToProgram: Set<Long>): SessionResponseDto {
        val session = findOwned(email, id)
        if (session.finishedAt != null) return session.toResponseDto()
        if (addToProgram.isNotEmpty()) {
            val workout = session.programWorkout
                ?: throw FieldException(HttpStatus.CONFLICT, "addToProgram", "This program workout no longer exists.")
            val additions = session.exercises.filter { it.added && it.id in addToProgram }
            if (additions.size != addToProgram.size || workout.exercises.size + additions.size > 30) {
                throw FieldException(HttpStatus.BAD_REQUEST, "addToProgram", "Select new exercises only. The workout limit is 30 exercises.")
            }
            additions.forEach { entry ->
                if (entry.sets.size !in 1..20) {
                    throw FieldException(HttpStatus.BAD_REQUEST, "addToProgram", "Each program exercise needs 1 to 20 sets.")
                }
                val plan = ProgramExercise(workout = workout, exercise = entry.exercise,
                    position = workout.exercises.size, restSeconds = entry.restSeconds)
                entry.sets.forEach { set ->
                    plan.sets += ProgramSet(programExercise = plan, position = set.position, dropSet = set.dropSet)
                }
                workout.exercises += plan
            }
            workout.program.updatedAt = Instant.now()
            programWorkoutRepository.save(workout)
        }
        session.finishedAt = Instant.now()
        return sessionRepository.saveAndFlush(session).toResponseDto()
    }

    @Transactional
    override fun delete(email: String, id: Long) {
        sessionRepository.delete(findOwned(email, id))
    }

    private fun findOwned(email: String, id: Long, write: Boolean = true): WorkoutSession {
        val user = userRepository.requireByEmail(email)
        return (if (write) sessionRepository.lockOwned(id, user.id) else sessionRepository.findByIdAndUserId(id, user.id))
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
        if (sessionExercise.slotId != null && sessionExercise.exercise.id != request.exerciseId) {
            throw FieldException(HttpStatus.BAD_REQUEST, "$path.exerciseId", "Choose a variant from this workout.")
        }
        sessionExercise.selected = sessionExercise.slotId == null || (request.selected ?: sessionExercise.selected)
        sessionExercise.supersetNext = request.supersetNext
        sessionExercise.restSeconds = if (request.clearRest) null else request.restSeconds ?: sessionExercise.restSeconds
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
        set.dropSet = position > 0 && request.dropSet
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
                    imageUrls = e.exercise.images.map { it.url },
                    position = e.position,
                    variant = e.variant,
                    slotId = e.slotId,
                    selected = e.selected,
                    added = e.added,
                    restSeconds = e.restSeconds,
                    supersetNext = e.supersetNext,
                    sets = e.sets.map { s ->
                        SessionSetResponseDto(
                            id = s.id!!,
                            position = s.position,
                            dropSet = s.dropSet,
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
