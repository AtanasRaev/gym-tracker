package com.gymtracker.backend.web

import com.gymtracker.backend.service.TeamService
import com.gymtracker.backend.web.dto.team.CreateTeamRequest
import com.gymtracker.backend.web.dto.team.JoinTeamRequest
import com.gymtracker.backend.web.dto.team.TeamDetails
import com.gymtracker.backend.web.dto.team.TeamSummary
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
@RequestMapping("/api/teams")
class TeamController(private val teams: TeamService) {
    @GetMapping
    fun findAll(authentication: Authentication): List<TeamSummary> =
        teams.findAll(authentication.name)

    @GetMapping("/{teamId}")
    fun findById(authentication: Authentication, @PathVariable teamId: UUID): TeamDetails =
        teams.findById(authentication.name, teamId)

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun create(authentication: Authentication, @Valid @RequestBody request: CreateTeamRequest): TeamDetails =
        teams.create(authentication.name, request.name)

    @PostMapping("/join")
    fun join(http: jakarta.servlet.http.HttpServletRequest, authentication: Authentication, @RequestBody request: JoinTeamRequest): TeamDetails =
        teams.join(authentication.name, request.inviteCode).also { http.setAttribute("joinedTeam", it.id) }
}
