package com.gymtracker.backend.service

import com.gymtracker.backend.web.dto.team.ProposeTeamTimeRequest
import com.gymtracker.backend.web.dto.team.TeamMember
import com.gymtracker.backend.web.dto.team.TeamTime
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import java.time.Duration
import java.time.OffsetDateTime
import java.time.temporal.ChronoUnit
import java.util.UUID

@Service
class TeamScheduleService(private val jdbc: JdbcClient, private val teams: TeamService, private val push: TeamTimePush) {
    @Transactional(readOnly = true)
    fun list(email: String, teamId: UUID, from: OffsetDateTime, until: OffsetDateTime): List<TeamTime> {
        teams.requireMember(email, teamId)
        if (!until.isAfter(from) || Duration.between(from, until) > Duration.ofDays(8)) {
            throw ResponseStatusException(HttpStatus.BAD_REQUEST, "Select a date range of up to eight days.")
        }
        val rows = jdbc.sql(
            """
            SELECT s.id, s.starts_at, author.username AS proposed_by, s.reason,
                   attendee.id AS attendee_id, attendee.username AS attendee_name
            FROM team_times s
            JOIN users author ON author.id = s.proposed_by
            LEFT JOIN team_attendance a ON a.team_id = s.team_id AND a.time_id = s.id
            LEFT JOIN users attendee ON attendee.id = a.user_id
            WHERE s.team_id = :teamId AND s.starts_at >= :from AND s.starts_at < :until
            ORDER BY s.starts_at, lower(attendee.username), attendee.id
            """
        ).param("teamId", teamId).param("from", from).param("until", until)
            .query(TimeRow::class.java).list().filterNotNull()
        return rows.groupBy { it.id }.values.map { sameTime ->
            val first = sameTime.first()
            val attendees = sameTime.mapNotNull { row ->
                row.attendeeId?.let { TeamMember(it, requireNotNull(row.attendeeName)) }
            }
            TeamTime(first.id, first.startsAt, first.proposedBy, first.reason, attendees)
        }
    }

    @Transactional
    fun propose(email: String, teamId: UUID, request: ProposeTeamTimeRequest) {
        val userId = teams.requireMember(email, teamId)
        val timeId = UUID.randomUUID()
        val inserted = jdbc.sql(
            """
            INSERT INTO team_times (team_id, id, starts_at, proposed_by, reason)
            VALUES (:teamId, :id, :startsAt, :userId, :reason)
            ON CONFLICT (team_id, starts_at) DO NOTHING
            """
        ).param("teamId", teamId)
            .param("id", timeId)
            .param("startsAt", request.startsAt.truncatedTo(ChronoUnit.MINUTES))
            .param("userId", userId)
            .param("reason", request.reason?.trim()?.ifEmpty { null })
            .update()
        if (inserted == 0) throw ResponseStatusException(HttpStatus.CONFLICT, "This time is already on the schedule.")
        push.enqueue(teamId, timeId, userId)
    }

    @Transactional
    fun setAttendance(email: String, teamId: UUID, timeId: UUID, coming: Boolean) {
        val userId = teams.requireMember(email, teamId)
        val time = jdbc.sql("SELECT id FROM team_times WHERE team_id = :teamId AND id = :timeId")
            .param("teamId", teamId).param("timeId", timeId).query(UUID::class.java).optional()
        if (time.isEmpty) throw ResponseStatusException(HttpStatus.NOT_FOUND, "Time not found.")
        val sql = if (coming) """
            INSERT INTO team_attendance (team_id, time_id, user_id)
            VALUES (:teamId, :timeId, :userId)
            ON CONFLICT DO NOTHING
        """ else """
            DELETE FROM team_attendance
            WHERE team_id = :teamId AND time_id = :timeId AND user_id = :userId
        """
        jdbc.sql(sql).param("teamId", teamId).param("timeId", timeId).param("userId", userId).update()
    }

    private data class TimeRow(
        val id: UUID,
        val startsAt: OffsetDateTime,
        val proposedBy: String,
        val reason: String?,
        val attendeeId: UUID?,
        val attendeeName: String?
    )
}
