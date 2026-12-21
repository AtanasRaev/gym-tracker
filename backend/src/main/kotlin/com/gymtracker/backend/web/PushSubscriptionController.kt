package com.gymtracker.backend.web

import com.gymtracker.backend.service.PUSH_SUBSCRIPTION_COOKIE
import com.gymtracker.backend.service.PushSubscriptions
import com.gymtracker.backend.service.RestTimerPush
import com.gymtracker.backend.service.pushSubscriptionId
import jakarta.servlet.http.HttpServletRequest
import jakarta.validation.Valid
import jakarta.validation.constraints.Size
import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import org.springframework.http.HttpHeaders
import org.springframework.http.ResponseCookie
import org.springframework.http.ResponseEntity
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.time.Duration
import java.util.UUID

@RestController
@RequestMapping("/api/notifications/push")
class PushSubscriptionController(private val subscriptions: PushSubscriptions, private val restPush: RestTimerPush) {
    data class Settings(val publicKey: String?, val enabled: Boolean, val browserKey: String?, val restEnabled: Boolean)

    data class Subscription(
        @field:Size(max = 2048) val endpoint: String,
        @field:Valid val keys: Keys
    )

    data class Keys(@field:Size(max = 87) val p256dh: String, @field:Size(max = 22) val auth: String)

    @GetMapping("", "/rest")
    fun settings(account: Authentication, request: HttpServletRequest): Settings {
        val browser = subscriptions.browser(account.name, request.pushSubscriptionId())
        return Settings(subscriptions.publicKey, browser?.teamEnabled == true, browser?.p256dh, browser?.restEnabled == true)
    }

    @PutMapping
    fun enable(account: Authentication, request: HttpServletRequest, @Valid @RequestBody subscription: Subscription): ResponseEntity<Void> {
        val id = subscriptions.enable(account.name, request.pushSubscriptionId(), subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth)
        return setCookie(request, id.toString(), Duration.ofDays(365))
    }

    @DeleteMapping
    fun disable(account: Authentication, request: HttpServletRequest): ResponseEntity<Void> {
        return disableFeature(account, request, rest = false)
    }

    data class RestTimer(
        @field:Valid val subscription: Subscription,
        val sessionId: Long,
        @field:Min(0) @field:Max(86_400_000) val delayMillis: Long
    )

    @PutMapping("/rest/timers/{timerId}")
    fun scheduleRest(account: Authentication, request: HttpServletRequest, @PathVariable timerId: UUID,
                     @Valid @RequestBody timer: RestTimer): ResponseEntity<Void> {
        val subscription = timer.subscription
        val id = restPush.schedule(account.name, request.pushSubscriptionId(), subscription.endpoint,
            subscription.keys.p256dh, subscription.keys.auth, timerId, timer.sessionId, timer.delayMillis)
        return setCookie(request, id.toString(), Duration.ofDays(365))
    }

    @DeleteMapping("/rest/timers/{timerId}")
    fun cancelRest(account: Authentication, request: HttpServletRequest, @PathVariable timerId: UUID): ResponseEntity<Void> {
        restPush.cancel(account.name, request.pushSubscriptionId(), timerId)
        return ResponseEntity.noContent().build()
    }

    @DeleteMapping("/rest")
    fun disableRest(account: Authentication, request: HttpServletRequest): ResponseEntity<Void> {
        return disableFeature(account, request, rest = true)
    }

    private fun disableFeature(account: Authentication, request: HttpServletRequest, rest: Boolean): ResponseEntity<Void> {
        val retained = subscriptions.disableFeature(account.name, request.pushSubscriptionId(), rest)
        return if (retained) ResponseEntity.noContent().build() else setCookie(request, "", Duration.ZERO)
    }

    private fun setCookie(request: HttpServletRequest, value: String, age: Duration): ResponseEntity<Void> {
        val cookie = ResponseCookie.from(PUSH_SUBSCRIPTION_COOKIE, value).path("/").maxAge(age)
            .httpOnly(true).secure(request.isSecure).sameSite("Lax").build()
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, cookie.toString()).build()
    }
}
