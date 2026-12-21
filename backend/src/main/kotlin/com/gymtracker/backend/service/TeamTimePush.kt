package com.gymtracker.backend.service

import org.slf4j.LoggerFactory
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Service
import tools.jackson.databind.json.JsonMapper
import java.io.IOException
import java.security.GeneralSecurityException
import java.time.OffsetDateTime
import java.util.UUID

@Service
class TeamTimePush(private val jdbc: JdbcClient, private val sender: WebPushSender, private val json: JsonMapper) {
    fun enqueue(teamId: UUID, timeId: UUID, proposerId: UUID) {
        if (sender.publicKey == null) return
        jdbc.sql(
            """
            INSERT INTO team_time_push_deliveries (team_id, time_id, subscription_id)
            SELECT member.team_id, :timeId, subscription.id
            FROM team_members member
            JOIN push_subscriptions subscription ON subscription.user_id = member.user_id
            WHERE member.team_id = :teamId AND member.user_id <> :proposerId AND subscription.team_enabled
            """
        ).param("teamId", teamId).param("timeId", timeId).param("proposerId", proposerId).update()
    }

    @Scheduled(fixedDelay = 5_000)
    fun sendPending() {
        if (sender.publicKey == null) return
        jdbc.sql("DELETE FROM team_time_push_deliveries WHERE expires_at <= now() OR attempts >= 5").update()
        repeat(20) {
            val delivery = claim() ?: return
            deliver(delivery)
        }
    }

    // Reserve the delivery before the HTTP request. A restart can retry an unfinished send.
    private fun claim(): Delivery? = jdbc.sql(
        """
        WITH due AS (
            SELECT delivery.id
            FROM team_time_push_deliveries delivery
            JOIN push_subscriptions subscription ON subscription.id = delivery.subscription_id
            JOIN team_members member ON member.team_id = delivery.team_id AND member.user_id = subscription.user_id
            WHERE delivery.next_attempt_at <= now() AND delivery.expires_at > now() AND delivery.attempts < 5
              AND subscription.team_enabled
            ORDER BY delivery.next_attempt_at, delivery.id
            LIMIT 1 FOR UPDATE OF delivery SKIP LOCKED
        )
        UPDATE team_time_push_deliveries delivery
        SET attempts = delivery.attempts + 1, next_attempt_at = now() + interval '1 minute'
        FROM due, push_subscriptions subscription, team_times time
        JOIN users author ON author.id = time.proposed_by
        WHERE delivery.id = due.id AND subscription.id = delivery.subscription_id
          AND time.team_id = delivery.team_id AND time.id = delivery.time_id
        RETURNING delivery.id, delivery.team_id, delivery.time_id, subscription.id AS subscription_id,
                  subscription.endpoint, subscription.p256dh, subscription.auth, time.starts_at,
                  author.username AS proposed_by,
                  EXTRACT(EPOCH FROM delivery.expires_at - now())::integer AS ttl
        """
    ).query(Delivery::class.java).optional().orElse(null)

    private fun deliver(delivery: Delivery) {
        val payload = json.writeValueAsBytes(mapOf(
            "teamId" to delivery.teamId.toString(),
            "timeId" to delivery.timeId.toString(),
            "startsAt" to delivery.startsAt.toInstant().toString(),
            "proposedBy" to delivery.proposedBy
        ))
        val status = try {
            sender.send(delivery.endpoint, delivery.p256dh, delivery.auth, payload, delivery.timeId.toString().replace("-", ""), delivery.ttl)
        } catch (_: IOException) {
            return // Keep the reservation so the worker can retry after the delay.
        } catch (_: GeneralSecurityException) {
            removeSubscription(delivery.subscriptionId)
            return
        } catch (_: IllegalArgumentException) {
            removeSubscription(delivery.subscriptionId)
            return
        }
        when (status) {
            in 200..299 -> removeDelivery(delivery.id)
            404, 410 -> removeSubscription(delivery.subscriptionId)
            429, in 500..599 -> Unit // Retry after the delay.
            else -> {
                logger.warn("Push service returned HTTP {} for delivery {}", status, delivery.id)
                removeDelivery(delivery.id)
            }
        }
    }

    private fun removeDelivery(id: Long) {
        jdbc.sql("DELETE FROM team_time_push_deliveries WHERE id = :id").param("id", id).update()
    }

    private fun removeSubscription(id: UUID) {
        jdbc.sql("DELETE FROM push_subscriptions WHERE id = :id").param("id", id).update()
    }

    private data class Delivery(
        val id: Long,
        val teamId: UUID,
        val timeId: UUID,
        val subscriptionId: UUID,
        val endpoint: String,
        val p256dh: String,
        val auth: String,
        val startsAt: OffsetDateTime,
        val proposedBy: String,
        val ttl: Int
    )

    private companion object {
        val logger = LoggerFactory.getLogger(TeamTimePush::class.java)
    }
}
