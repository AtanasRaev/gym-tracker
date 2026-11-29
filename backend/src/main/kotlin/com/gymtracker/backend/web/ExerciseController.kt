package com.gymtracker.backend.web

import com.gymtracker.backend.service.ExerciseService
import com.gymtracker.backend.web.dto.exercise.ExerciseResponseDto
import org.springframework.data.domain.Pageable
import org.springframework.data.domain.Sort
import org.springframework.data.web.PageableDefault
import org.springframework.data.web.PagedModel
import org.springframework.web.bind.annotation.GetMapping
import jakarta.validation.constraints.Size
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/exercises")
class ExerciseController(
    private val exerciseService: ExerciseService
) {
    /**
     * Pageable list: `?page=0&size=20&sort=name,asc`. Add `q=press` to find exercises by name,
     * `primaryMuscle=chest` to keep only the exercises with that primary muscle, and
     * `secondaryMuscle=triceps` to keep only the exercises with that secondary muscle.
     */
    @GetMapping
    fun findAll(
        @PageableDefault(size = 20, sort = ["name"], direction = Sort.Direction.ASC) pageable: Pageable,
        @RequestParam(required = false) @Size(max = 100) q: String?,
        @RequestParam(required = false) @Size(max = 100) primaryMuscle: String?,
        @RequestParam(required = false) @Size(max = 100) secondaryMuscle: String?
    ): PagedModel<ExerciseResponseDto> =
        PagedModel(exerciseService.findAll(pageable, q, primaryMuscle, secondaryMuscle))

    /** The muscle names that the muscle filters accept, A to Z. */
    @GetMapping("/muscles")
    fun findMuscles(): List<String> = exerciseService.findMuscles()
}
