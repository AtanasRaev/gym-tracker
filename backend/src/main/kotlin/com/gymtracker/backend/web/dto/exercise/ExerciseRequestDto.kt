package com.gymtracker.backend.web.dto.exercise

import com.gymtracker.backend.database.model.enums.ExerciseCategory
import com.gymtracker.backend.database.model.enums.ExerciseEquipment
import com.gymtracker.backend.database.model.enums.ExerciseForce
import com.gymtracker.backend.database.model.enums.ExerciseLevel
import com.gymtracker.backend.database.model.enums.ExerciseMechanic
import jakarta.validation.constraints.NotBlank
import jakarta.validation.constraints.NotEmpty
import jakarta.validation.constraints.Size

/**
 * A custom exercise. POST and PUT send all fields. Only the name and one primary muscle are required.
 * The muscle names must be names from `GET /api/exercises/muscles`.
 */
data class ExerciseRequestDto(
    @field:NotBlank(message = "Name cannot be empty")
    @field:Size(max = 255, message = "Name must be at most 255 characters")
    val name: String?,

    @field:NotEmpty(message = "Choose at least one primary muscle")
    @field:Size(max = 10, message = "Choose at most 10 primary muscles")
    val primaryMuscles: List<String>? = null,

    @field:Size(max = 10, message = "Choose at most 10 secondary muscles")
    val secondaryMuscles: List<String> = emptyList(),

    val category: ExerciseCategory? = null,
    val level: ExerciseLevel? = null,
    val equipment: ExerciseEquipment? = null,
    val force: ExerciseForce? = null,
    val mechanic: ExerciseMechanic? = null,

    @field:Size(max = 5000, message = "Instructions must be at most 5000 characters")
    val instructions: String? = null
)
