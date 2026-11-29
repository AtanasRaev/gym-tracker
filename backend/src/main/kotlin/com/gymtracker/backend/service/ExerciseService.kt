package com.gymtracker.backend.service

import com.gymtracker.backend.web.dto.exercise.ExerciseResponseDto
import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable

interface ExerciseService {
    /** All exercises, or only the exercises whose name contains [query] (letter case does not matter). */
    fun findAll(pageable: Pageable, query: String? = null): Page<ExerciseResponseDto>
}
