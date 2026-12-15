package com.gymtracker.backend.web

import com.gymtracker.backend.service.PUSH_SUBSCRIPTION_COOKIE
import com.gymtracker.backend.service.PushSubscriptions
import com.gymtracker.backend.service.pushSubscriptionId
import jakarta.servlet.http.HttpServletRequest
import jakarta.validation.Valid
import jakarta.validation.constraints.Size
import org.springframework.http.HttpHeaders
import org.springframework.http.ResponseCookie
import org.springframework.http.ResponseEntity
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.time.Duration

@RestController
@RequestMapping("/api/notifications/push")
class PushSubscriptionController(private val subscriptions: PushSubscriptions) {
    data class Settings(val publicKey: String?, val enabled: Boolean, val browserKey: String?)

    data class Subscription(
        @field:Size(max = 2048) val endpoint: String,
        @field:Valid val keys: Keys
    )

    data class Keys(@field:Size(max = 87) val p256dh: String, @field:Size(max = 22) val auth: String)

    @GetMapping
    fun settings(account: Authentication, request: HttpServletRequest): Settings {
        val key = subscriptions.browserKey(account.name, request.pushSubscriptionId())
        return Settings(subscriptions.publicKey, key != null, key)
    }

    @PutMapping
    fun enable(account: Authentication, request: HttpServletRequest, @Valid @RequestBody subscription: Subscription): ResponseEntity<Void> {
        val id = subscriptions.enable(account.name, request.pushSubscriptionId(), subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth)
        return setCookie(request, id.toString(), Duration.ofDays(365))
    }

    @DeleteMapping
    fun disable(account: Authentication, request: HttpServletRequest): ResponseEntity<Void> {
        subscriptions.disable(account.name, request.pushSubscriptionId())
        return setCookie(request, "", Duration.ZERO)
    }

    private fun setCookie(request: HttpServletRequest, value: String, age: Duration): ResponseEntity<Void> {
        val cookie = ResponseCookie.from(PUSH_SUBSCRIPTION_COOKIE, value).path("/").maxAge(age)
            .httpOnly(true).secure(request.isSecure).sameSite("Lax").build()
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, cookie.toString()).build()
    }
}
