package com.gymtracker.backend.service

import com.gymtracker.backend.web.dto.exercise.ExerciseResponseDto
import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable

interface ExerciseService {
    /**
     * All exercises, or only the exercises whose name contains [query] and that have [muscle]
     * as a primary muscle. Letter case does not matter.
     */
    fun findAll(pageable: Pageable, query: String? = null, muscle: String? = null): Page<ExerciseResponseDto>

    /** The names of the muscle groups that are a primary muscle of at least one exercise, A to Z. */
    fun findMuscles(): List<String>
}
