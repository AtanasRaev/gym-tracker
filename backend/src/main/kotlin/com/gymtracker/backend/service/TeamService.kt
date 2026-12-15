package com.gymtracker.backend.service

import com.gymtracker.backend.database.repository.UserEntityRepository
import com.gymtracker.backend.web.dto.team.TeamDetails
import com.gymtracker.backend.web.dto.team.TeamMember
import com.gymtracker.backend.web.dto.team.TeamSummary
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import java.util.UUID

@Service
class TeamService(
    private val jdbc: JdbcClient,
    private val users: UserEntityRepository
) {
    @Transactional(readOnly = true)
    fun findAll(email: String): List<TeamSummary> {
        val userId = users.requireByEmail(email).id
        return jdbc.sql(
            """
            SELECT t.id, t.name, count(member.user_id) AS member_count
            FROM team_members own
            JOIN teams t ON t.id = own.team_id
            JOIN team_members member ON member.team_id = t.id
            WHERE own.user_id = :userId
            GROUP BY t.id
            ORDER BY lower(t.name), t.id
            """
        ).param("userId", userId).query(TeamSummary::class.java).list().filterNotNull()
    }

    @Transactional(readOnly = true)
    fun findById(email: String, teamId: UUID): TeamDetails =
        details(teamId, users.requireByEmail(email).id)

    fun requireMember(email: String, teamId: UUID): UUID {
        val userId = users.requireByEmail(email).id
        val member = jdbc.sql(
            "SELECT user_id FROM team_members WHERE team_id = :teamId AND user_id = :userId"
        ).param("teamId", teamId)
            .param("userId", userId)
            .query(UUID::class.java)
            .optional()
        return member.orElseThrow { ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found.") }
    }

    @Transactional
    fun create(email: String, name: String): TeamDetails {
        val userId = users.requireByEmail(email).id
        val teamId = UUID.randomUUID()
        jdbc.sql(
            """
            INSERT INTO teams (id, name, owner_id, invite_code)
            VALUES (:teamId, :name, :userId, :inviteCode)
            """
        ).param("teamId", teamId)
            .param("name", name.trim())
            .param("userId", userId)
            .param("inviteCode", UUID.randomUUID())
            .update()
        addMember(teamId, userId)
        return details(teamId, userId)
    }

    @Transactional
    fun join(email: String, inviteCode: UUID): TeamDetails {
        val userId = users.requireByEmail(email).id
        val teamId = jdbc.sql("SELECT id FROM teams WHERE invite_code = :inviteCode")
            .param("inviteCode", inviteCode)
            .query(UUID::class.java)
            .optional()
            .orElseThrow { ResponseStatusException(HttpStatus.NOT_FOUND, "This invite link is invalid.") }
        addMember(teamId, userId)
        return details(teamId, userId)
    }

    private fun addMember(teamId: UUID, userId: UUID) {
        jdbc.sql(
            """
            INSERT INTO team_members (team_id, user_id) VALUES (:teamId, :userId)
            ON CONFLICT (team_id, user_id) DO NOTHING
            """
        ).param("teamId", teamId).param("userId", userId).update()
    }

    private fun details(teamId: UUID, userId: UUID): TeamDetails {
        val team = jdbc.sql(
            """
            SELECT t.name, t.owner_id,
                   CASE WHEN t.owner_id = :userId THEN t.invite_code END AS invite_code
            FROM teams t
            JOIN team_members m ON m.team_id = t.id
            WHERE t.id = :teamId AND m.user_id = :userId
            """
        ).param("teamId", teamId)
            .param("userId", userId)
            .query(TeamRow::class.java)
            .optional()
            .orElseThrow { ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found.") }
        val members = jdbc.sql(
            """
            SELECT u.id, u.username
            FROM users u
            JOIN team_members m ON m.user_id = u.id
            WHERE m.team_id = :teamId
            ORDER BY lower(u.username), u.id
            """
        ).param("teamId", teamId).query(TeamMember::class.java).list().filterNotNull()
        return TeamDetails(teamId, team.name, team.ownerId, members, team.inviteCode)
    }

    private data class TeamRow(val name: String, val ownerId: UUID, val inviteCode: UUID?)
}
