package com.gymtracker.backend.web.dto.team

import com.gymtracker.backend.web.dto.exercise.ExerciseRequestDto
import com.gymtracker.backend.web.dto.setting.ExerciseSettingRequestDto
import java.math.BigDecimal
import java.time.OffsetDateTime
import java.util.UUID

enum class TeamTrainingKind { PROGRAM, WORKOUT, SESSION, SETTINGS, SETS }

data class ShareTrainingRequest(
    val kind: TeamTrainingKind,
    val sourceId: Long,
    val workoutId: Long? = null,
    val exerciseEntryId: Long? = null,
    val includeSettings: Boolean = true
)

data class TrainingCopyRequest(val includeSettings: Boolean = true)

data class TeamTrainingSummary(
    val id: UUID,
    val kind: TeamTrainingKind,
    val name: String,
    val author: String,
    val createdAt: OffsetDateTime,
    val suggestionCount: Long
)

data class TeamTraining(
    val id: UUID,
    val kind: TeamTrainingKind,
    val author: String,
    val createdAt: OffsetDateTime,
    val content: TrainingSnapshot
)

data class TrainingSnapshot(
    val name: String,
    val description: String? = null,
    val workouts: List<SharedWorkout> = emptyList(),
    val exercises: Map<Long, SharedExerciseInfo>
)

data class SharedWorkout(val id: Long, val name: String, val exercises: List<SharedExercise>)

data class SharedExercise(
    val id: Long,
    val exerciseId: Long,
    val restSeconds: Int?,
    val notes: String?,
    val supersetNext: Boolean,
    val sets: List<SharedSet>,
    val alternates: List<SharedExercise> = emptyList()
)

data class SharedExerciseInfo(
    val name: String,
    val settings: List<ExerciseSettingRequestDto>,
    val custom: ExerciseRequestDto? = null
)

data class SharedSet(
    val id: Long,
    val targetReps: Int?,
    val reps: Int? = null,
    val kg: BigDecimal?,
    val dropSet: Boolean,
    val completed: Boolean = false
)

data class TrainingCopy(val programId: Long? = null, val sessionId: Long? = null)
