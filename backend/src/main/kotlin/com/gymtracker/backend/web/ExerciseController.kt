package com.gymtracker.backend.web

import com.gymtracker.backend.database.model.enums.ExerciseEquipment
import com.gymtracker.backend.service.ExerciseService
import com.gymtracker.backend.service.ExerciseSource
import com.gymtracker.backend.web.dto.exercise.ExerciseRequestDto
import com.gymtracker.backend.web.dto.exercise.ExerciseResponseDto
import jakarta.validation.Valid
import jakarta.validation.constraints.Size
import org.springframework.data.domain.Pageable
import org.springframework.data.domain.Sort
import org.springframework.data.web.PageableDefault
import org.springframework.data.web.PagedModel
import org.springframework.http.HttpStatus
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import java.security.Principal

@RestController
@RequestMapping("/api/exercises")
class ExerciseController(
    private val exerciseService: ExerciseService
) {
    /**
     * Pageable list: `?page=0&size=20&sort=name,asc`. Add `q=press` to find exercises by name,
     * `primaryMuscle=chest` to keep only the exercises with that primary muscle, and
     * `secondaryMuscle=triceps` to keep only the exercises with that secondary muscle, and
     * `source=CUSTOM` or `source=CATALOG` to keep only the custom exercises or only the catalog, and
     * `equipment=BARBELL` to keep only the exercises with that equipment.
     * A logged-in user also gets their custom exercises.
     */
    @GetMapping
    fun findAll(
        principal: Principal?,
        @PageableDefault(size = 20, sort = ["name"], direction = Sort.Direction.ASC) pageable: Pageable,
        @RequestParam(required = false) @Size(max = 100) q: String?,
        @RequestParam(required = false) @Size(max = 100) primaryMuscle: String?,
        @RequestParam(required = false) @Size(max = 100) secondaryMuscle: String?,
        @RequestParam(required = false) source: ExerciseSource?,
        @RequestParam(required = false) equipment: ExerciseEquipment?
    ): PagedModel<ExerciseResponseDto> =
        PagedModel(exerciseService.findAll(pageable, principal?.name, q, primaryMuscle, secondaryMuscle, source, equipment))

    /**
     * The equipment values that the equipment filter can give results for. It uses the same
     * `q`, `primaryMuscle`, `secondaryMuscle` and `source` filters as the list.
     */
    @GetMapping("/equipment")
    fun findEquipment(
        principal: Principal?,
        @RequestParam(required = false) @Size(max = 100) q: String?,
        @RequestParam(required = false) @Size(max = 100) primaryMuscle: String?,
        @RequestParam(required = false) @Size(max = 100) secondaryMuscle: String?,
        @RequestParam(required = false) source: ExerciseSource?
    ): List<ExerciseEquipment> =
        exerciseService.findEquipment(principal?.name, q, primaryMuscle, secondaryMuscle, source)

    /** The muscle names that the muscle filters accept, A to Z. */
    @GetMapping("/muscles")
    fun findMuscles(): List<String> = exerciseService.findMuscles()

    /** Creates a custom exercise. Only the user who creates it can see it. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun create(authentication: Authentication, @Valid @RequestBody request: ExerciseRequestDto): ExerciseResponseDto =
        exerciseService.create(authentication.name, request)

    @PutMapping("/{id}")
    fun update(
        authentication: Authentication,
        @PathVariable id: Long,
        @Valid @RequestBody request: ExerciseRequestDto
    ): ExerciseResponseDto = exerciseService.update(authentication.name, id, request)

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun delete(authentication: Authentication, @PathVariable id: Long) =
        exerciseService.delete(authentication.name, id)
}
