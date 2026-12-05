package com.gymtracker.backend.web

import com.gymtracker.backend.service.TrainingProgramService
import com.gymtracker.backend.web.dto.program.ProgramRequestDto
import com.gymtracker.backend.web.dto.program.ProgramResponseDto
import com.gymtracker.backend.web.dto.program.ProgramSummaryDto
import jakarta.validation.Valid
import org.springframework.http.HttpStatus
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/** Programs of the logged-in user. See [ProgramRequestDto] for how PUT matches the items. */
@RestController
@RequestMapping("/api/programs")
class TrainingProgramController(
    private val programService: TrainingProgramService
) {
    @GetMapping
    fun findAll(authentication: Authentication): List<ProgramSummaryDto> =
        programService.findAll(authentication.name)

    @GetMapping("/{id}")
    fun findById(authentication: Authentication, @PathVariable id: Long): ProgramResponseDto =
        programService.findById(authentication.name, id)

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun create(authentication: Authentication, @Valid @RequestBody request: ProgramRequestDto): ProgramResponseDto =
        programService.create(authentication.name, request)

    @PutMapping("/{id}")
    fun update(
        authentication: Authentication,
        @PathVariable id: Long,
        @Valid @RequestBody request: ProgramRequestDto
    ): ProgramResponseDto = programService.update(authentication.name, id, request)

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun delete(authentication: Authentication, @PathVariable id: Long) =
        programService.delete(authentication.name, id)

    /** Makes the program the active program. The program that was active before is no longer active. */
    @PutMapping("/{id}/active")
    fun activate(authentication: Authentication, @PathVariable id: Long): ProgramResponseDto =
        programService.activate(authentication.name, id)

    /** The program is no longer active. */
    @DeleteMapping("/{id}/active")
    fun deactivate(authentication: Authentication, @PathVariable id: Long): ProgramResponseDto =
        programService.deactivate(authentication.name, id)
}
