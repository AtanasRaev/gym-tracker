package com.gymtracker.backend.service

import org.slf4j.LoggerFactory
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import tools.jackson.databind.json.JsonMapper
import java.io.IOException
import java.security.GeneralSecurityException
import java.util.UUID

@Service
class RestTimerPush(
    private val jdbc: JdbcClient,
    private val subscriptions: PushSubscriptions,
    private val sender: WebPushSender,
    private val json: JsonMapper
) {
    @Transactional
    fun schedule(
        email: String, previousId: UUID?, endpoint: String, p256dh: String, auth: String,
        timerId: UUID, sessionId: Long, delayMillis: Long
    ): UUID {
        val subscriptionId = subscriptions.enable(email, previousId, endpoint, p256dh, auth, rest = true)
        val saved = jdbc.sql(
            """
            INSERT INTO rest_push_deliveries (subscription_id, timer_id, session_id, revision, due_at, next_attempt_at)
            SELECT subscription.id, :timerId, session.id, :revision,
                   now() + :delayMillis * interval '1 millisecond', now() + :delayMillis * interval '1 millisecond'
            FROM push_subscriptions subscription
            JOIN workout_sessions session ON session.user_id = subscription.user_id
            WHERE subscription.id = :subscriptionId AND session.id = :sessionId AND session.finished_at IS NULL
            ON CONFLICT (subscription_id, timer_id) DO UPDATE SET session_id = excluded.session_id,
                revision = excluded.revision, due_at = excluded.due_at, next_attempt_at = excluded.next_attempt_at, attempts = 0
            """
        ).param("subscriptionId", subscriptionId).param("timerId", timerId).param("sessionId", sessionId)
            .param("revision", UUID.randomUUID()).param("delayMillis", delayMillis).update()
        if (saved == 0) throw ResponseStatusException(HttpStatus.NOT_FOUND, "Active workout not found.")
        return subscriptionId
    }

    @Transactional
    fun cancel(email: String, subscriptionId: UUID?, timerId: UUID) {
        if (subscriptionId == null) return
        jdbc.sql(
            """
            DELETE FROM rest_push_deliveries delivery
            USING push_subscriptions subscription, users account
            WHERE delivery.subscription_id = subscription.id AND subscription.user_id = account.id
              AND lower(account.email) = lower(:email) AND subscription.id = :subscriptionId AND delivery.timer_id = :timerId
            """
        ).param("email", email).param("subscriptionId", subscriptionId).param("timerId", timerId).update()
    }

    @Scheduled(fixedDelay = 1_000)
    fun sendPending() {
        if (sender.publicKey == null) return
        jdbc.sql(
            """
            DELETE FROM rest_push_deliveries delivery USING workout_sessions session
            WHERE delivery.session_id = session.id
              AND (delivery.due_at + interval '2 minutes' <= now() OR delivery.attempts >= 5 OR session.finished_at IS NOT NULL)
            """
        ).update()
        repeat(20) {
            val delivery = claim() ?: return
            deliver(delivery)
        }
    }

    private fun claim(): Delivery? = jdbc.sql(
        """
        WITH due AS (
            SELECT delivery.subscription_id, delivery.timer_id
            FROM rest_push_deliveries delivery
            JOIN push_subscriptions subscription ON subscription.id = delivery.subscription_id
            JOIN workout_sessions session ON session.id = delivery.session_id
            WHERE delivery.next_attempt_at <= now() AND delivery.due_at + interval '2 minutes' > now()
              AND delivery.attempts < 5 AND subscription.rest_enabled AND session.finished_at IS NULL
            ORDER BY delivery.next_attempt_at
            LIMIT 1 FOR UPDATE OF delivery SKIP LOCKED
        )
        UPDATE rest_push_deliveries delivery
        SET attempts = delivery.attempts + 1, next_attempt_at = now() + interval '5 seconds'
        FROM due, push_subscriptions subscription
        WHERE delivery.subscription_id = due.subscription_id AND delivery.timer_id = due.timer_id
          AND subscription.id = delivery.subscription_id
        RETURNING delivery.subscription_id, delivery.timer_id, delivery.session_id, delivery.revision,
                  subscription.endpoint, subscription.p256dh, subscription.auth,
                  GREATEST(0, EXTRACT(EPOCH FROM delivery.due_at + interval '2 minutes' - now())::integer) AS ttl
        """
    ).query(Delivery::class.java).optional().orElse(null)

    private fun deliver(delivery: Delivery) {
        val payload = json.writeValueAsBytes(mapOf(
            "type" to "rest", "sessionId" to delivery.sessionId, "timerId" to delivery.timerId.toString()
        ))
        val status = try {
            sender.send(delivery.endpoint, delivery.p256dh, delivery.auth, payload, delivery.timerId.toString().replace("-", ""), delivery.ttl)
        } catch (_: IOException) {
            return
        } catch (_: GeneralSecurityException) {
            removeSubscription(delivery.subscriptionId)
            return
        } catch (_: IllegalArgumentException) {
            removeSubscription(delivery.subscriptionId)
            return
        }
        when (status) {
            in 200..299 -> removeDelivery(delivery)
            404, 410 -> removeSubscription(delivery.subscriptionId)
            429, in 500..599 -> Unit
            else -> {
                logger.warn("Push service returned HTTP {} for rest timer {}", status, delivery.timerId)
                removeDelivery(delivery)
            }
        }
    }

    private fun removeDelivery(delivery: Delivery) {
        jdbc.sql("DELETE FROM rest_push_deliveries WHERE subscription_id = :subscriptionId AND timer_id = :timerId AND revision = :revision")
            .param("subscriptionId", delivery.subscriptionId).param("timerId", delivery.timerId)
            .param("revision", delivery.revision).update()
    }

    private fun removeSubscription(id: UUID) {
        jdbc.sql("DELETE FROM push_subscriptions WHERE id = :id").param("id", id).update()
    }

    private data class Delivery(
        val subscriptionId: UUID,
        val timerId: UUID,
        val sessionId: Long,
        val revision: UUID,
        val endpoint: String,
        val p256dh: String,
        val auth: String,
        val ttl: Int
    )

    private companion object {
        val logger = LoggerFactory.getLogger(RestTimerPush::class.java)
    }
}
