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

    @Transactional(readOnly = true)
    fun browserKey(email: String, id: UUID?): String? {
        if (id == null) return null
        return jdbc.sql("SELECT p256dh FROM push_subscriptions WHERE id = :id AND user_id = :userId")
            .param("id", id).param("userId", users.requireByEmail(email).id).query(String::class.java).optional().orElse(null)
    }

    @Transactional
    fun enable(email: String, previousId: UUID?, endpoint: String, p256dh: String, auth: String): UUID {
        if (publicKey == null) throw ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Team notifications are unavailable.")
        val decoder = Base64.getUrlDecoder()
        val validKeys = runCatching {
            val publicKey = decoder.decode(p256dh)
            publicKey.size == 65 && publicKey[0] == 4.toByte() && decoder.decode(auth).size == 16
        }.getOrDefault(false)
        if (!validKeys || pushEndpoint(endpoint) == null) {
            throw ResponseStatusException(HttpStatus.BAD_REQUEST, "This browser's push subscription is unsupported.")
        }

        val userId = users.requireByEmail(email).id
        val id = jdbc.sql(
            """
            INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth)
            VALUES (:id, :userId, :endpoint, :p256dh, :auth)
            ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth
            WHERE push_subscriptions.user_id = excluded.user_id
            RETURNING id
            """
        ).param("id", UUID.randomUUID()).param("userId", userId).param("endpoint", endpoint)
            .param("p256dh", p256dh).param("auth", auth).query(UUID::class.java).optional()
            .orElseThrow { ResponseStatusException(HttpStatus.CONFLICT, "This browser is subscribed to another account. Turn off its old subscription and try again.") }
        if (previousId != null && previousId != id) remove(userId, previousId)
        return id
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
