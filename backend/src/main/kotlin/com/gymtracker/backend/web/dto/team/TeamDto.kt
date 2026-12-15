package com.gymtracker.backend.web.dto.team

import jakarta.validation.constraints.NotBlank
import jakarta.validation.constraints.Size
import java.util.UUID

data class CreateTeamRequest(
    @field:NotBlank(message = "Enter a team name.")
    @field:Size(max = 100, message = "Use 100 characters or fewer.")
    val name: String
)

data class JoinTeamRequest(val inviteCode: UUID)

data class TeamSummary(val id: UUID, val name: String, val memberCount: Long)

data class TeamMember(val id: UUID, val username: String)

data class TeamDetails(
    val id: UUID,
    val name: String,
    val ownerId: UUID,
    val members: List<TeamMember>,
    val inviteCode: UUID?
)
