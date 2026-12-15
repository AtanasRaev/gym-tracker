package com.gymtracker.backend.web.dto.session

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
 * Starts a session. With [programWorkoutId], the session copies the exercises and sets of that
 * workout. The user enters the reps and weight. Without a workout ID, the session is empty.
 */
data class StartSessionRequestDto(
    val programWorkoutId: Long? = null,

    @field:Size(max = 255, message = "Name must be at most 255 characters")
    val name: String? = null,
    val variantSelections: Map<Long, VariantSelectionDto> = emptyMap()
)

data class VariantSelectionDto(val variantId: Long, val exerciseId: Long)

/** The full session. PUT matches the items by `id` in the same way as a program. */
data class SessionRequestDto(
    @field:NotBlank(message = "Name cannot be empty")
    @field:Size(max = 255, message = "Name must be at most 255 characters")
    val name: String?,

    @field:Size(max = 2000, message = "Notes must be at most 2000 characters")
    val notes: String? = null,

    @field:Valid
    @field:Size(max = 90, message = "A session can have at most 90 exercise variants")
    val exercises: List<SessionExerciseRequestDto> = emptyList()
)

data class SessionExerciseRequestDto(
    val supersetNext: Boolean = false,
    val selected: Boolean? = null,
    @field:Min(0)
    @field:Max(3600)
    val restSeconds: Int? = null,
    val clearRest: Boolean = false,
    val id: Long? = null,

    @field:NotNull(message = "Choose an exercise")
    val exerciseId: Long?,

    @field:Valid
    @field:Size(max = 30, message = "An exercise can have at most 30 sets")
    val sets: List<SessionSetRequestDto> = emptyList()
)

/** A completed set must have reps and kg. Use 0 kg for a bodyweight exercise. */
data class SessionSetRequestDto(
    val dropSet: Boolean = false,
    val id: Long? = null,

    @field:Min(value = 0, message = "Reps cannot be negative")
    @field:Max(value = 1000, message = "Reps must be at most 1000")
    val reps: Int? = null,

    @field:DecimalMin(value = "0", message = "Weight cannot be negative")
    @field:Digits(integer = 4, fraction = 2, message = "Weight must be at most 9999.99 kg, with 2 decimals")
    val kg: BigDecimal? = null,

    val completed: Boolean = false
)
