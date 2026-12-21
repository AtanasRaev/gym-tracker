package com.gymtracker.backend.service

import com.gymtracker.backend.database.repository.UserEntityRepository
import jakarta.servlet.http.HttpServletRequest
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import java.util.Base64
import java.util.UUID

const val PUSH_SUBSCRIPTION_COOKIE = "gym-push-subscription"

fun HttpServletRequest.pushSubscriptionId(): UUID? = cookies
    ?.firstOrNull { it.name == PUSH_SUBSCRIPTION_COOKIE }
    ?.value?.let { runCatching { UUID.fromString(it) }.getOrNull() }

@Service
class PushSubscriptions(
    private val jdbc: JdbcClient,
    private val users: UserEntityRepository,
    private val sender: WebPushSender
) {
    val publicKey get() = sender.publicKey

    data class Browser(val p256dh: String, val teamEnabled: Boolean, val restEnabled: Boolean)

    @Transactional(readOnly = true)
    fun browser(email: String, id: UUID?): Browser? {
        if (id == null) return null
        return jdbc.sql("SELECT p256dh, team_enabled, rest_enabled FROM push_subscriptions WHERE id = :id AND user_id = :userId")
            .param("id", id).param("userId", users.requireByEmail(email).id).query(Browser::class.java).optional().orElse(null)
    }

    @Transactional
    fun enable(email: String, previousId: UUID?, endpoint: String, p256dh: String, auth: String, rest: Boolean = false): UUID {
        if (publicKey == null) throw ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Push notifications are unavailable.")
        val decoder = Base64.getUrlDecoder()
        val validKeys = runCatching {
            val publicKey = decoder.decode(p256dh)
            publicKey.size == 65 && publicKey[0] == 4.toByte() && decoder.decode(auth).size == 16
        }.getOrDefault(false)
        if (!validKeys || pushEndpoint(endpoint) == null) {
            throw ResponseStatusException(HttpStatus.BAD_REQUEST, "This browser's push subscription is unsupported.")
        }

        val userId = users.requireByEmail(email).id
        val previous = browser(email, previousId)
        val id = jdbc.sql(
            """
            INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, team_enabled, rest_enabled)
            VALUES (:id, :userId, :endpoint, :p256dh, :auth, :newTeam, :newRest)
            ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
                team_enabled = push_subscriptions.team_enabled OR :team,
                rest_enabled = push_subscriptions.rest_enabled OR :rest
            WHERE push_subscriptions.user_id = excluded.user_id
            RETURNING id
            """
        ).param("id", UUID.randomUUID()).param("userId", userId).param("endpoint", endpoint)
            .param("p256dh", p256dh).param("auth", auth)
            .param("team", !rest).param("rest", rest)
            .param("newTeam", !rest || previous?.teamEnabled == true).param("newRest", rest || previous?.restEnabled == true)
            .query(UUID::class.java).optional()
            .orElseThrow { ResponseStatusException(HttpStatus.CONFLICT, "This browser is subscribed to another account. Turn off its old subscription and try again.") }
        if (previousId != null && previousId != id) remove(userId, previousId)
        return id
    }

    @Transactional
    fun disableFeature(email: String, id: UUID?, rest: Boolean): Boolean {
        if (id == null) return false
        val userId = users.requireByEmail(email).id
        val feature = if (rest) "rest_enabled" else "team_enabled"
        val deliveries = if (rest) "rest_push_deliveries" else "team_time_push_deliveries"
        val updated = jdbc.sql("UPDATE push_subscriptions SET $feature = false WHERE id = :id AND user_id = :userId")
            .param("id", id).param("userId", userId).update()
        if (updated == 0) return false
        jdbc.sql("DELETE FROM $deliveries WHERE subscription_id = :id").param("id", id).update()
        val removed = jdbc.sql("DELETE FROM push_subscriptions WHERE id = :id AND NOT team_enabled AND NOT rest_enabled")
            .param("id", id).update()
        return removed == 0
    }

    @Transactional
    fun disable(email: String, id: UUID?) {
        if (id == null) return
        val user = users.findByEmailIgnoreCase(normalizeEmail(email)) ?: return
        remove(user.id, id)
    }

    private fun remove(userId: UUID, id: UUID) {
        jdbc.sql("DELETE FROM push_subscriptions WHERE id = :id AND user_id = :userId")
            .param("id", id).param("userId", userId).update()
    }
}
