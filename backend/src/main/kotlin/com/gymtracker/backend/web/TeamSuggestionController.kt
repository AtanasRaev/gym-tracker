package com.gymtracker.backend.web

import com.gymtracker.backend.service.TeamSuggestionService
import com.gymtracker.backend.web.dto.team.ApplySuggestionRequest
import com.gymtracker.backend.web.dto.team.CreateTeamSuggestionRequest
import com.gymtracker.backend.web.dto.team.SuggestionReview
import com.gymtracker.backend.web.dto.team.TeamSuggestion
import jakarta.validation.Valid
import org.springframework.http.HttpStatus
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import java.util.UUID

@RestController
@RequestMapping("/api/teams/{teamId}/training/{trainingId}/suggestions")
class TeamSuggestionController(private val suggestions: TeamSuggestionService) {
    @GetMapping
    fun list(authentication: Authentication, @PathVariable teamId: UUID, @PathVariable trainingId: UUID): List<TeamSuggestion> =
        suggestions.list(authentication.name, teamId, trainingId)

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun create(
        authentication: Authentication, @PathVariable teamId: UUID, @PathVariable trainingId: UUID,
        @Valid @RequestBody request: CreateTeamSuggestionRequest
    ): TeamSuggestion = suggestions.create(authentication.name, teamId, trainingId, request)

    @GetMapping("/{suggestionId}/review")
    fun review(
        authentication: Authentication, @PathVariable teamId: UUID, @PathVariable trainingId: UUID,
        @PathVariable suggestionId: UUID
    ): SuggestionReview = suggestions.review(authentication.name, teamId, trainingId, suggestionId)

    @PostMapping("/{suggestionId}/apply")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun apply(
        authentication: Authentication, @PathVariable teamId: UUID, @PathVariable trainingId: UUID,
        @PathVariable suggestionId: UUID, @RequestBody request: ApplySuggestionRequest
    ) = suggestions.apply(authentication.name, teamId, trainingId, suggestionId, request.token)
}
