package com.gymtracker.backend.web.dto.program

import jakarta.validation.Valid
import jakarta.validation.constraints.DecimalMin
import jakarta.validation.constraints.Digits
import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import jakarta.validation.constraints.NotBlank
import jakarta.validation.constraints.NotNull
import jakarta.validation.constraints.Size
import java.math.BigDecimal

/**
 * The full program. POST and PUT send all of it.
 *
 * - An item with an `id` updates that item. The `id` must be part of the same parent in this program.
 * - An item without an `id` is a new item.
 * - The server deletes the items that are not in the request.
 * - The list order sets the positions.
 */
data class ProgramRequestDto(
    @field:NotBlank(message = "Name cannot be empty")
    @field:Size(max = 255, message = "Name must be at most 255 characters")
    val name: String?,

    @field:Size(max = 2000, message = "Description must be at most 2000 characters")
    val description: String? = null,

    val archived: Boolean = false,

    @field:Valid
    @field:Size(max = 14, message = "A program can have at most 14 workouts")
    val workouts: List<ProgramWorkoutRequestDto> = emptyList()
)

data class ProgramWorkoutRequestDto(
    val id: Long? = null,

    @field:NotBlank(message = "Name cannot be empty")
    @field:Size(max = 255, message = "Name must be at most 255 characters")
    val name: String?,

    @field:Valid
    @field:Size(max = 30, message = "A workout can have at most 30 exercises")
    val exercises: List<ProgramExerciseRequestDto> = emptyList()
)

data class ProgramExerciseRequestDto(
    val supersetNext: Boolean = false,
    val id: Long? = null,

    @field:NotNull(message = "Choose an exercise")
    val exerciseId: Long?,

    @field:Min(value = 0, message = "Rest cannot be negative")
    @field:Max(value = 3600, message = "Rest must be at most 3600 seconds")
    val restSeconds: Int? = null,

    @field:Size(max = 2000, message = "Notes must be at most 2000 characters")
    val notes: String? = null,

    @field:Valid
    @field:Size(max = 20, message = "An exercise can have at most 20 sets")
    val sets: List<ProgramSetRequestDto> = emptyList(),

    /** Variants B and C of this slot. An alternate cannot have alternates. */
    @field:Valid
    @field:Size(max = 2, message = "An exercise can have at most 2 alternates")
    val alternates: List<ProgramExerciseRequestDto> = emptyList()
)

data class ProgramSetRequestDto(
    val dropSet: Boolean = false,
    val id: Long? = null,

    /** Optional. A program plans only the number of sets. */
    @field:Min(value = 1, message = "Reps must be at least 1")
    @field:Max(value = 1000, message = "Reps must be at most 1000")
    val targetReps: Int? = null,

    @field:DecimalMin(value = "0", message = "Weight cannot be negative")
    @field:Digits(integer = 4, fraction = 2, message = "Weight must be at most 9999.99 kg, with 2 decimals")
    val targetKg: BigDecimal? = null
)
