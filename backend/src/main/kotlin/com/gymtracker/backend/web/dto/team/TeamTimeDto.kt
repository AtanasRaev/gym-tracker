package com.gymtracker.backend.web.dto.team

import jakarta.validation.constraints.Size
import java.time.OffsetDateTime
import java.util.UUID

data class ProposeTeamTimeRequest(
    val startsAt: OffsetDateTime,
    @field:Size(max = 500, message = "Use 500 characters or fewer.")
    val reason: String? = null
)

data class TeamTime(
    val id: UUID,
    val startsAt: OffsetDateTime,
    val proposedBy: String,
    val reason: String?,
    val attendees: List<TeamMember>
)
