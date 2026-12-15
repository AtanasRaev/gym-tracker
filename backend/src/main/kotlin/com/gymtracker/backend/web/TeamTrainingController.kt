package com.gymtracker.backend.web

import com.gymtracker.backend.service.TeamTrainingService
import com.gymtracker.backend.web.dto.team.ShareTrainingRequest
import com.gymtracker.backend.web.dto.team.TeamTraining
import com.gymtracker.backend.web.dto.team.TeamTrainingSummary
import com.gymtracker.backend.web.dto.team.TrainingCopy
import com.gymtracker.backend.web.dto.team.TrainingCopyRequest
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
@RequestMapping("/api/teams/{teamId}/training")
class TeamTrainingController(private val training: TeamTrainingService) {
    @GetMapping
    fun list(authentication: Authentication, @PathVariable teamId: UUID): List<TeamTrainingSummary> =
        training.list(authentication.name, teamId)

    @GetMapping("/{trainingId}")
    fun get(
        authentication: Authentication, @PathVariable teamId: UUID, @PathVariable trainingId: UUID
    ): TeamTraining = training.get(authentication.name, teamId, trainingId)

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun share(
        authentication: Authentication, @PathVariable teamId: UUID, @RequestBody request: ShareTrainingRequest
    ): TeamTraining = training.share(authentication.name, teamId, request)

    @PostMapping("/{trainingId}/copy")
    fun copy(
        authentication: Authentication, @PathVariable teamId: UUID, @PathVariable trainingId: UUID,
        @RequestBody request: TrainingCopyRequest
    ): TrainingCopy = training.copy(authentication.name, teamId, trainingId, request.includeSettings)
}
