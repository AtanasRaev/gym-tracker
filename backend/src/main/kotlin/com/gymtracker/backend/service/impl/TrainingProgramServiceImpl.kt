package com.gymtracker.backend.service.impl

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.ProgramExercise
import com.gymtracker.backend.database.model.ProgramSet
import com.gymtracker.backend.database.model.ProgramWorkout
import com.gymtracker.backend.database.model.TrainingProgram
import com.gymtracker.backend.database.repository.ExerciseRepository
import com.gymtracker.backend.database.repository.TrainingProgramRepository
import com.gymtracker.backend.database.repository.UserEntityRepository
import com.gymtracker.backend.database.repository.UserExerciseSettingRepository
import com.gymtracker.backend.exception.FieldException
import com.gymtracker.backend.service.TrainingProgramService
import com.gymtracker.backend.service.requireByEmail
import com.gymtracker.backend.web.dto.program.ProgramExerciseRequestDto
import com.gymtracker.backend.web.dto.program.ProgramExerciseResponseDto
import com.gymtracker.backend.web.dto.program.ProgramRequestDto
import com.gymtracker.backend.web.dto.program.ProgramResponseDto
import com.gymtracker.backend.web.dto.program.ProgramSetRequestDto
import com.gymtracker.backend.web.dto.program.ProgramSetResponseDto
import com.gymtracker.backend.web.dto.program.ProgramSummaryDto
import com.gymtracker.backend.web.dto.program.ProgramWorkoutRequestDto
import com.gymtracker.backend.web.dto.program.ProgramWorkoutResponseDto
import com.gymtracker.backend.web.dto.setting.ExerciseSettingResponseDto
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import java.time.Instant
import java.util.UUID

@Service
class TrainingProgramServiceImpl(
    private val programRepository: TrainingProgramRepository,
    private val userRepository: UserEntityRepository,
    private val exerciseRepository: ExerciseRepository,
    private val settingRepository: UserExerciseSettingRepository
) : TrainingProgramService {

    @Transactional(readOnly = true)
    override fun findAll(email: String): List<ProgramSummaryDto> {
        val user = userRepository.requireByEmail(email)
        return programRepository.findAllByUserIdOrderByUpdatedAtDesc(user.id).map { it.toSummaryDto() }
    }

    @Transactional(readOnly = true)
    override fun findById(email: String, id: Long): ProgramResponseDto =
        findOwned(email, id).toResponseDto()

    @Transactional
    override fun create(email: String, request: ProgramRequestDto): ProgramResponseDto {
        val user = userRepository.requireByEmail(email)
        val program = TrainingProgram(user = user, name = request.name!!.trim())
        apply(program, request)
        // The first program, or a new program when no program is active, becomes active
        program.active = !program.archived && !programRepository.existsByUserIdAndActiveIsTrue(user.id)
        return programRepository.saveAndFlush(program).toResponseDto()
    }

    @Transactional
    override fun update(email: String, id: Long, request: ProgramRequestDto): ProgramResponseDto {
        val userId = userRepository.requireByEmail(email).id
        val program = programRepository.lockOwned(id, userId)
            ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "Program not found.")
        apply(program, request)
        // An archived program is not active
        if (program.archived) program.active = false
        // A change to a child row only does not make the program row dirty, so set the time here
        program.updatedAt = Instant.now()
        return programRepository.saveAndFlush(program).toResponseDto()
    }

    @Transactional
    override fun delete(email: String, id: Long) {
        // The sessions of the program stay. The database sets their program_workout_id to NULL.
        programRepository.delete(findOwned(email, id))
    }

    @Transactional
    override fun activate(email: String, id: Long): ProgramResponseDto {
        val user = userRepository.requireByEmail(email)
        val program = programRepository.findByIdAndUserId(id, user.id)
            ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "Program not found.")
        if (program.archived) {
            throw ResponseStatusException(HttpStatus.CONFLICT, "An archived program cannot be active. Restore it first.")
        }
        if (program.active) return program.toResponseDto()
        programRepository.clearActive(user.id)
        // clearActive clears the persistence context: load the program again
        val fresh = programRepository.findByIdAndUserId(id, user.id)!!
        fresh.active = true
        return programRepository.saveAndFlush(fresh).toResponseDto()
    }

    @Transactional
    override fun deactivate(email: String, id: Long): ProgramResponseDto {
        val program = findOwned(email, id)
        program.active = false
        return programRepository.saveAndFlush(program).toResponseDto()
    }

    private fun findOwned(email: String, id: Long): TrainingProgram {
        val user = userRepository.requireByEmail(email)
        return programRepository.findByIdAndUserId(id, user.id)
            ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "Program not found.")
    }

    private fun apply(program: TrainingProgram, request: ProgramRequestDto) {
        val exercises = loadExercises(request, program.user.id)
        program.name = request.name!!.trim()
        program.description = request.description?.trim()?.ifEmpty { null }
        program.archived = request.archived

        syncChildren(
            current = program.workouts,
            requested = request.workouts,
            path = "workouts",
            idOf = { it.id },
            owner = "program",
            requestIdOf = { it.id },
            create = { _, position -> ProgramWorkout(program = program, name = "", position = position) },
            update = { workout, r, position, path -> applyWorkout(workout, r, position, path, exercises) }
        )
    }

    private fun applyWorkout(
        workout: ProgramWorkout,
        request: ProgramWorkoutRequestDto,
        position: Int,
        path: String,
        exercises: Map<Long, Exercise>
    ) {
        workout.name = request.name!!.trim()
        if (request.exercises.lastOrNull()?.supersetNext == true) {
            throw FieldException(HttpStatus.BAD_REQUEST, "$path.exercises", "A superset needs another exercise.")
        }
        workout.position = position
        syncChildren(
            current = workout.exercises,
            requested = request.exercises,
            path = "$path.exercises",
            idOf = { it.id },
            owner = "program",
            requestIdOf = { it.id },
            create = { r, i -> ProgramExercise(workout = workout, exercise = exercises.getValue(r.exerciseId!!), position = i) },
            update = { exercise, r, i, p -> applyExercise(exercise, r, i, p, exercises) }
        )
    }

    private fun applyExercise(
        programExercise: ProgramExercise,
        request: ProgramExerciseRequestDto,
        position: Int,
        path: String,
        exercises: Map<Long, Exercise>
    ) {
        programExercise.exercise = exercises.getValue(request.exerciseId!!)
        programExercise.position = position
        programExercise.supersetNext = request.supersetNext
        programExercise.restSeconds = request.restSeconds
        programExercise.notes = request.notes?.trim()?.ifEmpty { null }
        syncChildren(
            current = programExercise.sets,
            requested = request.sets,
            path = "$path.sets",
            idOf = { it.id },
            owner = "program",
            requestIdOf = { it.id },
            create = { r, i -> ProgramSet(programExercise = programExercise, position = i, targetReps = r.targetReps) },
            update = { set, r, i, _ -> applySet(set, r, i) }
        )
        if (programExercise.parent != null) {
            if (request.alternates.isNotEmpty()) {
                throw FieldException(HttpStatus.BAD_REQUEST, "$path.alternates", "An alternate cannot have alternates.")
            }
            return
        }
        // Alternates have position 1 (B) and 2 (C). The slot itself is A.
        syncChildren(
            current = programExercise.alternates,
            requested = request.alternates,
            path = "$path.alternates",
            idOf = { it.id },
            owner = "exercise",
            requestIdOf = { it.id },
            create = { r, i -> ProgramExercise(parent = programExercise, exercise = exercises.getValue(r.exerciseId!!), position = i + 1) },
            update = { alternate, r, i, p -> applyExercise(alternate, r, i + 1, p, exercises) }
        )
    }

    private fun applySet(set: ProgramSet, request: ProgramSetRequestDto, position: Int) {
        set.position = position
        set.dropSet = position > 0 && request.dropSet
        set.targetReps = request.targetReps
        set.targetKg = request.targetKg
    }

    /**
     * Loads all exercises of the request in one query. Rejects the IDs that do not exist
     * and the custom exercises of other users.
     */
    private fun loadExercises(request: ProgramRequestDto, userId: UUID): Map<Long, Exercise> {
        val ids = request.workouts
            .flatMap { w -> w.exercises.flatMap { e -> listOf(e) + e.alternates } }
            .mapNotNull { it.exerciseId }
            .toSet()
        val found = exerciseRepository.findAllVisible(ids, userId).associateBy { it.id!! }
        fun check(exercise: ProgramExerciseRequestDto, path: String) {
            if (exercise.exerciseId !in found) {
                throw FieldException(HttpStatus.BAD_REQUEST, "$path.exerciseId", "This exercise does not exist.")
            }
        }
        request.workouts.forEachIndexed { w, workout ->
            workout.exercises.forEachIndexed { e, exercise ->
                val path = "workouts[$w].exercises[$e]"
                check(exercise, path)
                exercise.alternates.forEachIndexed { a, alternate -> check(alternate, "$path.alternates[$a]") }
            }
        }
        return found
    }

    private fun TrainingProgram.toSummaryDto() = ProgramSummaryDto(
        id = id!!,
        name = name,
        description = description,
        archived = archived,
        active = active,
        workoutCount = workouts.size,
        createdAt = createdAt!!,
        updatedAt = updatedAt!!
    )

    private fun TrainingProgram.toResponseDto(): ProgramResponseDto {
        // The settings of all exercises and alternates of the program, in one query
        val exerciseIds = workouts
            .flatMap { w -> w.exercises.flatMap { e -> listOf(e) + e.alternates } }
            .map { it.exercise.id!! }
            .toSet()
        val settings = if (exerciseIds.isEmpty()) emptyMap() else settingRepository
            .findAllByUserIdAndExerciseIdInOrderByPosition(user.id, exerciseIds)
            .groupBy({ it.exercise.id!! }) {
                ExerciseSettingResponseDto(id = it.id!!, name = it.name, value = it.value, unit = it.unit, position = it.position)
            }
        return toResponseDto(settings)
    }

    private fun TrainingProgram.toResponseDto(settings: Map<Long, List<ExerciseSettingResponseDto>>) = ProgramResponseDto(
        id = id!!,
        name = name,
        description = description,
        archived = archived,
        active = active,
        createdAt = createdAt!!,
        updatedAt = updatedAt!!,
        workouts = workouts.map { w ->
            ProgramWorkoutResponseDto(
                id = w.id!!,
                name = w.name,
                position = w.position,
                exercises = w.exercises.map { it.toResponseDto(settings) }
            )
        }
    )

    private fun ProgramExercise.toResponseDto(
        settings: Map<Long, List<ExerciseSettingResponseDto>>
    ): ProgramExerciseResponseDto = ProgramExerciseResponseDto(
        id = id!!,
        exerciseId = exercise.id!!,
        exerciseName = exercise.name,
        position = position,
        supersetNext = supersetNext,
        restSeconds = restSeconds,
        notes = notes,
        sets = sets.map { s ->
            ProgramSetResponseDto(dropSet = s.dropSet, id = s.id!!, position = s.position, targetReps = s.targetReps, targetKg = s.targetKg)
        },
        alternates = alternates.map { it.toResponseDto(settings) },
        settings = settings[exercise.id!!].orEmpty()
    )
}
