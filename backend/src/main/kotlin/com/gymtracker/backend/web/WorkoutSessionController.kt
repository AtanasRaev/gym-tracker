package com.gymtracker.backend.web

import com.gymtracker.backend.service.WorkoutSessionService
import com.gymtracker.backend.web.dto.session.SessionRequestDto
import com.gymtracker.backend.web.dto.session.SessionResponseDto
import com.gymtracker.backend.web.dto.session.SessionSummaryDto
import com.gymtracker.backend.web.dto.session.StartSessionRequestDto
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

/**
 * Logged sessions of the logged-in user. Each session response gives, for each exercise,
 * the sets of the last time the user did it (`previous`) and the machine settings.
 */
@RestController
@RequestMapping("/api/sessions")
class WorkoutSessionController(
    private val sessionService: WorkoutSessionService
) {
    @GetMapping
    fun findAll(authentication: Authentication): List<SessionSummaryDto> =
        sessionService.findAll(authentication.name)

    @GetMapping("/{id}")
    fun findById(authentication: Authentication, @PathVariable id: Long): SessionResponseDto =
        sessionService.findById(authentication.name, id)

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun start(authentication: Authentication, @Valid @RequestBody request: StartSessionRequestDto): SessionResponseDto =
        sessionService.start(authentication.name, request)

    @PutMapping("/{id}")
    fun update(
        authentication: Authentication,
        @PathVariable id: Long,
        @Valid @RequestBody request: SessionRequestDto
    ): SessionResponseDto = sessionService.update(authentication.name, id, request)

    @PostMapping("/{id}/finish")
    fun finish(
        authentication: Authentication,
        @PathVariable id: Long,
        @RequestBody(required = false) request: FinishRequest?
    ): SessionResponseDto = sessionService.finish(authentication.name, id, request?.addToProgram.orEmpty())

    data class FinishRequest(val addToProgram: Set<Long> = emptySet())

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun delete(authentication: Authentication, @PathVariable id: Long) =
        sessionService.delete(authentication.name, id)
}
