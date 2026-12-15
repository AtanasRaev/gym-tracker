package com.gymtracker.backend.web.dto.session

import com.gymtracker.backend.web.dto.setting.ExerciseSettingResponseDto
import java.math.BigDecimal
import java.time.Instant

/** One row of the session history. */
data class SessionSummaryDto(
    val id: Long,
    val name: String,
    val programWorkoutId: Long?,
    val startedAt: Instant,
    val finishedAt: Instant?,
    val exerciseCount: Int,
    val completedSetCount: Int
)

data class SessionResponseDto(
    val id: Long,
    val name: String,
    val programWorkoutId: Long?,
    val startedAt: Instant,
    val finishedAt: Instant?,
    val notes: String?,
    val exercises: List<SessionExerciseResponseDto>
)

data class SessionExerciseResponseDto(
    val supersetNext: Boolean = false,
    val slotId: Long?,
    val selected: Boolean,
    val added: Boolean,
    val restSeconds: Int?,
    val id: Long,
    val exerciseId: Long,
    val exerciseName: String,
    val imageUrls: List<String>,
    val position: Int,
    /** The program variant: 0 = A, 1 = B, 2 = C. Null when the slot has no alternates. */
    val variant: Int?,
    val sets: List<SessionSetResponseDto>,
    /** The last time the user did this exercise, or null when there is no earlier finished session. */
    val previous: PreviousExerciseDto?,
    /** The machine settings of the user for this exercise. */
    val settings: List<ExerciseSettingResponseDto>
)

data class SessionSetResponseDto(
    val dropSet: Boolean = false,
    val id: Long,
    val position: Int,
    val targetReps: Int?,
    val reps: Int?,
    val kg: BigDecimal?,
    val completed: Boolean,
    val completedAt: Instant?
)

/** The completed sets of the exercise from an earlier session, in set order. */
data class PreviousExerciseDto(
    val sessionId: Long,
    val sessionName: String,
    val finishedAt: Instant,
    val sets: List<PreviousSetDto>
)

data class PreviousSetDto(
    val reps: Int,
    val kg: BigDecimal
)
