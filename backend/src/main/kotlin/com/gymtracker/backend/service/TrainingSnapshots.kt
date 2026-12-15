package com.gymtracker.backend.service

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.repository.ExerciseRepository
import com.gymtracker.backend.database.repository.UserEntityRepository
import com.gymtracker.backend.web.dto.exercise.ExerciseRequestDto
import com.gymtracker.backend.web.dto.program.ProgramExerciseResponseDto
import com.gymtracker.backend.web.dto.program.ProgramResponseDto
import com.gymtracker.backend.web.dto.program.ProgramWorkoutResponseDto
import com.gymtracker.backend.web.dto.session.SessionResponseDto
import com.gymtracker.backend.web.dto.setting.ExerciseSettingRequestDto
import com.gymtracker.backend.web.dto.setting.ExerciseSettingResponseDto
import com.gymtracker.backend.web.dto.team.ShareTrainingRequest
import com.gymtracker.backend.web.dto.team.SharedExercise
import com.gymtracker.backend.web.dto.team.SharedExerciseInfo
import com.gymtracker.backend.web.dto.team.SharedSet
import com.gymtracker.backend.web.dto.team.SharedWorkout
import com.gymtracker.backend.web.dto.team.TeamTrainingKind
import com.gymtracker.backend.web.dto.team.TrainingSnapshot
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Component
import org.springframework.web.server.ResponseStatusException
import java.util.UUID

@Component
class TrainingSnapshots(
    private val programs: TrainingProgramService,
    private val sessions: WorkoutSessionService,
    private val settings: ExerciseSettingService,
    private val catalog: ExerciseRepository,
    private val users: UserEntityRepository
) {
    fun fromSource(email: String, request: ShareTrainingRequest): TrainingSnapshot {
        val userId = users.requireByEmail(email).id
        return when (request.kind) {
            TeamTrainingKind.PROGRAM -> program(userId, programs.findById(email, request.sourceId), request.includeSettings)
            TeamTrainingKind.WORKOUT, TeamTrainingKind.SETS -> workout(email, userId, request)
            TeamTrainingKind.SESSION -> {
                val session = sessions.findById(email, request.sourceId)
                if (session.finishedAt == null) {
                    throw ResponseStatusException(HttpStatus.BAD_REQUEST, "Finish the workout before you share it.")
                }
                session(userId, session, request.includeSettings)
            }
            TeamTrainingKind.SETTINGS -> {
                val exercise = catalog.findVisible(request.sourceId, userId)
                    ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "Exercise not found.")
                val info = exercise.info(settings.findAll(email, request.sourceId).map { it.input() })
                TrainingSnapshot(exercise.name, exercises = mapOf(request.sourceId to info))
            }
        }
    }

    fun program(userId: UUID, program: ProgramResponseDto, includeSettings: Boolean = true): TrainingSnapshot =
        TrainingSnapshot(
            program.name, program.description, program.workouts.map { it.shared() },
            exerciseInfo(userId, program.workouts.flatMap { it.exercises }.settings(includeSettings))
        )

    fun session(userId: UUID, session: SessionResponseDto, includeSettings: Boolean = true): TrainingSnapshot {
        val selected = session.exercises.filter { it.selected }
        val exercises = selected.map { exercise ->
            SharedExercise(
                exercise.id, exercise.exerciseId, exercise.restSeconds, null, exercise.supersetNext,
                exercise.sets.map { SharedSet(it.id, it.targetReps, it.reps, it.kg, it.dropSet, it.completed) }
            )
        }
        val info = selected.associate { e -> e.exerciseId to e.settings.map { it.input() }.takeIf { includeSettings }.orEmpty() }
        return TrainingSnapshot(
            session.name, session.notes, listOf(SharedWorkout(session.id, session.name, exercises)),
            exerciseInfo(userId, info)
        )
    }

    private fun workout(email: String, userId: UUID, request: ShareTrainingRequest): TrainingSnapshot {
        val program = programs.findById(email, request.sourceId)
        val workout = program.workouts.find { it.id == request.workoutId }
            ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "Workout not found.")
        if (request.kind == TeamTrainingKind.WORKOUT) {
            return TrainingSnapshot(
                workout.name, workouts = listOf(workout.shared()),
                exercises = exerciseInfo(userId, workout.exercises.settings(request.includeSettings))
            )
        }
        val entry = workout.exercises.flatMap { listOf(it) + it.alternates }.find { it.id == request.exerciseEntryId }
            ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "Exercise not found in this workout.")
        val sets = entry.shared().copy(supersetNext = false, alternates = emptyList())
        return TrainingSnapshot(
            entry.exerciseName,
            workouts = listOf(SharedWorkout(workout.id, entry.exerciseName, listOf(sets))),
            exercises = exerciseInfo(userId, listOf(entry.copy(alternates = emptyList())).settings(request.includeSettings))
        )
    }

    private fun exerciseInfo(
        userId: UUID,
        settingsById: Map<Long, List<ExerciseSettingRequestDto>>
    ): Map<Long, SharedExerciseInfo> {
        if (settingsById.isEmpty()) return emptyMap()
        return catalog.findAllVisible(settingsById.keys, userId).associate { exercise ->
            val id = requireNotNull(exercise.id)
            id to exercise.info(settingsById.getValue(id))
        }.toSortedMap()
    }

    private fun List<ProgramExerciseResponseDto>.settings(includeSettings: Boolean) =
        flatMap { listOf(it) + it.alternates }.associate { entry ->
            entry.exerciseId to entry.settings.map { it.input() }.takeIf { includeSettings }.orEmpty()
        }

    private fun ProgramWorkoutResponseDto.shared() = SharedWorkout(id, name, exercises.map { it.shared() })

    private fun ProgramExerciseResponseDto.shared(): SharedExercise = SharedExercise(
        id, exerciseId, restSeconds, notes, supersetNext,
        sets.map { SharedSet(it.id, it.targetReps, kg = it.targetKg, dropSet = it.dropSet) },
        alternates.map { it.shared() }
    )

    private fun Exercise.info(settings: List<ExerciseSettingRequestDto>) = SharedExerciseInfo(
        name, settings,
        owner?.let {
            ExerciseRequestDto(
                name, primaryMuscles.map { it.name }.sorted(), secondaryMuscles.map { it.name }.sorted(),
                category, level, equipment, force, mechanic, instructions
            )
        }
    )
}

internal fun ExerciseSettingResponseDto.input() = ExerciseSettingRequestDto(name, value, unit)
