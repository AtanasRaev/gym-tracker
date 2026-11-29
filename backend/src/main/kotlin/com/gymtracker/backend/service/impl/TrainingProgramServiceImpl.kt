package com.gymtracker.backend.service.impl

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.ProgramExercise
import com.gymtracker.backend.database.model.ProgramSet
import com.gymtracker.backend.database.model.ProgramWorkout
import com.gymtracker.backend.database.model.TrainingProgram
import com.gymtracker.backend.database.repository.ExerciseRepository
import com.gymtracker.backend.database.repository.TrainingProgramRepository
import com.gymtracker.backend.database.repository.UserEntityRepository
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
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import java.time.Instant

@Service
class TrainingProgramServiceImpl(
    private val programRepository: TrainingProgramRepository,
    private val userRepository: UserEntityRepository,
    private val exerciseRepository: ExerciseRepository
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
        return programRepository.saveAndFlush(program).toResponseDto()
    }

    @Transactional
    override fun update(email: String, id: Long, request: ProgramRequestDto): ProgramResponseDto {
        val program = findOwned(email, id)
        apply(program, request)
        // A change to a child row only does not make the program row dirty, so set the time here
        program.updatedAt = Instant.now()
        return programRepository.saveAndFlush(program).toResponseDto()
    }

    @Transactional
    override fun delete(email: String, id: Long) {
        // The sessions of the program stay. The database sets their program_workout_id to NULL.
        programRepository.delete(findOwned(email, id))
    }

    private fun findOwned(email: String, id: Long): TrainingProgram {
        val user = userRepository.requireByEmail(email)
        return programRepository.findByIdAndUserId(id, user.id)
            ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "Program not found.")
    }

    private fun apply(program: TrainingProgram, request: ProgramRequestDto) {
        val exercises = loadExercises(request)
        program.name = request.name!!.trim()
        program.description = request.description?.trim()?.ifEmpty { null }
        program.archived = request.archived

        syncChildren(
            current = program.workouts,
            requested = request.workouts,
            path = "workouts",
            idOf = { it.id },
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
        workout.position = position
        syncChildren(
            current = workout.exercises,
            requested = request.exercises,
            path = "$path.exercises",
            idOf = { it.id },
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
        programExercise.restSeconds = request.restSeconds
        programExercise.notes = request.notes?.trim()?.ifEmpty { null }
        syncChildren(
            current = programExercise.sets,
            requested = request.sets,
            path = "$path.sets",
            idOf = { it.id },
            requestIdOf = { it.id },
            create = { r, i -> ProgramSet(programExercise = programExercise, position = i, targetReps = r.targetReps!!) },
            update = { set, r, i, _ -> applySet(set, r, i) }
        )
    }

    private fun applySet(set: ProgramSet, request: ProgramSetRequestDto, position: Int) {
        set.position = position
        set.targetReps = request.targetReps!!
        set.targetKg = request.targetKg
    }

    /** Loads all exercises of the request in one query, and rejects the IDs that do not exist. */
    private fun loadExercises(request: ProgramRequestDto): Map<Long, Exercise> {
        val ids = request.workouts.flatMap { w -> w.exercises.mapNotNull { it.exerciseId } }.toSet()
        val found = exerciseRepository.findAllById(ids).associateBy { it.id!! }
        request.workouts.forEachIndexed { w, workout ->
            workout.exercises.forEachIndexed { e, exercise ->
                if (exercise.exerciseId !in found) {
                    throw FieldException(
                        HttpStatus.BAD_REQUEST,
                        "workouts[$w].exercises[$e].exerciseId",
                        "This exercise does not exist."
                    )
                }
            }
        }
        return found
    }

    /**
     * Makes [current] match [requested]: it updates the items with a known ID, adds the items
     * without an ID, and removes the other items (orphanRemoval deletes them).
     * IDs stay the same, so sessions keep their link to a workout after an edit.
     */
    private fun <E, R> syncChildren(
        current: MutableList<E>,
        requested: List<R>,
        path: String,
        idOf: (E) -> Long?,
        requestIdOf: (R) -> Long?,
        create: (R, Int) -> E,
        update: (E, R, Int, String) -> Unit
    ) {
        val byId = current.associateBy(idOf)
        val used = mutableSetOf<Long>()
        val result = requested.mapIndexed { i, r ->
            val itemPath = "$path[$i]"
            val id = requestIdOf(r)
            val item = if (id == null) {
                create(r, i)
            } else {
                if (!used.add(id)) {
                    throw FieldException(HttpStatus.BAD_REQUEST, "$itemPath.id", "This item is in the request more than once.")
                }
                byId[id] ?: throw FieldException(
                    HttpStatus.BAD_REQUEST, "$itemPath.id", "This item is not part of this program."
                )
            }
            update(item, r, i, itemPath)
            item
        }
        current.clear()
        current.addAll(result)
    }

    private fun TrainingProgram.toSummaryDto() = ProgramSummaryDto(
        id = id!!,
        name = name,
        description = description,
        archived = archived,
        workoutCount = workouts.size,
        createdAt = createdAt!!,
        updatedAt = updatedAt!!
    )

    private fun TrainingProgram.toResponseDto() = ProgramResponseDto(
        id = id!!,
        name = name,
        description = description,
        archived = archived,
        createdAt = createdAt!!,
        updatedAt = updatedAt!!,
        workouts = workouts.map { w ->
            ProgramWorkoutResponseDto(
                id = w.id!!,
                name = w.name,
                position = w.position,
                exercises = w.exercises.map { e ->
                    ProgramExerciseResponseDto(
                        id = e.id!!,
                        exerciseId = e.exercise.id!!,
                        exerciseName = e.exercise.name,
                        position = e.position,
                        restSeconds = e.restSeconds,
                        notes = e.notes,
                        sets = e.sets.map { s ->
                            ProgramSetResponseDto(id = s.id!!, position = s.position, targetReps = s.targetReps, targetKg = s.targetKg)
                        }
                    )
                }
            )
        }
    )
}
