package com.gymtracker.backend.web

import com.gymtracker.backend.service.TeamScheduleService
import com.gymtracker.backend.web.dto.team.ProposeTeamTimeRequest
import com.gymtracker.backend.web.dto.team.TeamTime
import jakarta.validation.Valid
import org.springframework.format.annotation.DateTimeFormat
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
import java.time.OffsetDateTime
import java.util.UUID

@RestController
@RequestMapping("/api/teams/{teamId}/times")
class TeamScheduleController(private val schedule: TeamScheduleService) {
    @GetMapping
    fun list(
        authentication: Authentication,
        @PathVariable teamId: UUID,
        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) from: OffsetDateTime,
        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) until: OffsetDateTime
    ): List<TeamTime> = schedule.list(authentication.name, teamId, from, until)

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun propose(
        authentication: Authentication,
        @PathVariable teamId: UUID,
        @Valid @RequestBody request: ProposeTeamTimeRequest
    ) = schedule.propose(authentication.name, teamId, request)

    @PutMapping("/{timeId}/attendance")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun attend(authentication: Authentication, @PathVariable teamId: UUID, @PathVariable timeId: UUID) =
        schedule.setAttendance(authentication.name, teamId, timeId, true)

    @DeleteMapping("/{timeId}/attendance")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun skip(authentication: Authentication, @PathVariable teamId: UUID, @PathVariable timeId: UUID) =
        schedule.setAttendance(authentication.name, teamId, timeId, false)
}
