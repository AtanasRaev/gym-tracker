package com.gymtracker.backend.service

import com.gymtracker.backend.web.dto.exercise.ExerciseResponseDto
import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable

interface ExerciseService {
    /**
     * All exercises, or only the exercises whose name contains [query], that have [primaryMuscle]
     * as a primary muscle, and that have [secondaryMuscle] as a secondary muscle.
     * Letter case does not matter.
     */
    fun findAll(
        pageable: Pageable,
        query: String? = null,
        primaryMuscle: String? = null,
        secondaryMuscle: String? = null
    ): Page<ExerciseResponseDto>

    /** The names of the muscle groups that at least one exercise uses, A to Z. */
    fun findMuscles(): List<String>
}
