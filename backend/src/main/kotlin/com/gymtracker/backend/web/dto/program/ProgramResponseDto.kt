package com.gymtracker.backend.web.dto.program

import com.gymtracker.backend.web.dto.setting.ExerciseSettingResponseDto
import java.math.BigDecimal
import java.time.Instant

/** One row of the program list. */
data class ProgramSummaryDto(
    val id: Long,
    val name: String,
    val description: String?,
    val archived: Boolean,
    val active: Boolean,
    val workoutCount: Int,
    val createdAt: Instant,
    val updatedAt: Instant
)

data class ProgramResponseDto(
    val id: Long,
    val name: String,
    val description: String?,
    val archived: Boolean,
    val active: Boolean,
    val createdAt: Instant,
    val updatedAt: Instant,
    val workouts: List<ProgramWorkoutResponseDto>
)

data class ProgramWorkoutResponseDto(
    val id: Long,
    val name: String,
    val position: Int,
    val exercises: List<ProgramExerciseResponseDto>
)

data class ProgramExerciseResponseDto(
    val supersetNext: Boolean = false,
    val id: Long,
    val exerciseId: Long,
    val exerciseName: String,
    val position: Int,
    val restSeconds: Int?,
    val notes: String?,
    val sets: List<ProgramSetResponseDto>,
    /** Variants B and C of this slot, in rotation order. */
    val alternates: List<ProgramExerciseResponseDto> = emptyList(),
    /** The machine settings of the user for this exercise. The same in every program and session. */
    val settings: List<ExerciseSettingResponseDto> = emptyList()
)

data class ProgramSetResponseDto(
    val dropSet: Boolean = false,
    val id: Long,
    val position: Int,
    val targetReps: Int?,
    val targetKg: BigDecimal?
)
