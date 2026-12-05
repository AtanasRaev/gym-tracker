package com.gymtracker.backend.service

import com.gymtracker.backend.database.model.enums.ExerciseEquipment
import com.gymtracker.backend.web.dto.exercise.ExerciseRequestDto
import com.gymtracker.backend.web.dto.exercise.ExerciseResponseDto
import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable

interface ExerciseService {
    /**
     * The catalog plus the custom exercises of [email] (a null [email] gets only the catalog).
     * With filters, only the exercises whose name contains [query], that have [primaryMuscle]
     * as a primary muscle, that have [secondaryMuscle] as a secondary muscle, and that use [equipment].
     * Letter case does not matter.
     */
    fun findAll(
        pageable: Pageable,
        email: String? = null,
        query: String? = null,
        primaryMuscle: String? = null,
        secondaryMuscle: String? = null,
        source: ExerciseSource? = null,
        equipment: ExerciseEquipment? = null
    ): Page<ExerciseResponseDto>

    /**
     * The equipment of the exercises that [findAll] finds with the same filters, without the
     * equipment filter. In the order of [ExerciseEquipment].
     */
    fun findEquipment(
        email: String? = null,
        query: String? = null,
        primaryMuscle: String? = null,
        secondaryMuscle: String? = null,
        source: ExerciseSource? = null
    ): List<ExerciseEquipment>

    /** The names of the muscle groups that at least one exercise uses, A to Z. */
    fun findMuscles(): List<String>

    fun create(email: String, request: ExerciseRequestDto): ExerciseResponseDto

    /** Only the owner can edit a custom exercise. Other exercises give 404. */
    fun update(email: String, id: Long, request: ExerciseRequestDto): ExerciseResponseDto

    /** Only the owner can delete a custom exercise. Gives 409 while a program or a session uses it. */
    fun delete(email: String, id: Long)
}
