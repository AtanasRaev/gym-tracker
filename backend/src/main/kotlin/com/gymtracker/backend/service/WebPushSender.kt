package com.gymtracker.backend.service

import com.interaso.webpush.VapidKeys
import com.interaso.webpush.WebPush
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.stereotype.Component
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.Base64

@ConfigurationProperties("web-push")
data class WebPushProperties(val subject: String = "", val publicKey: String = "", val privateKey: String = "")

@Component
class WebPushSender(properties: WebPushProperties) {
    private val push = if (properties.publicKey.isBlank() && properties.privateKey.isBlank()) null else {
        require(properties.subject.isNotBlank()) { "Set WEB_PUSH_SUBJECT to the public site URL." }
        WebPush(properties.subject, VapidKeys.create(properties.publicKey, properties.privateKey))
    }
    val publicKey: String? = push?.vapidKeys?.applicationServerKey?.let(Base64.getUrlEncoder().withoutPadding()::encodeToString)

    private val http = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(5))
        .followRedirects(HttpClient.Redirect.NEVER)
        .build()

    fun send(endpoint: String, p256dh: String, auth: String, payload: ByteArray, topic: String, ttl: Int): Int {
        val uri = requireNotNull(pushEndpoint(endpoint))
        val sender = checkNotNull(push)
        val decoder = Base64.getUrlDecoder()
        val body = sender.getBody(payload, decoder.decode(p256dh), decoder.decode(auth))
        val request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(10))
            .POST(HttpRequest.BodyPublishers.ofByteArray(body))
        sender.getHeaders(endpoint, ttl, topic, WebPush.Urgency.Normal).forEach { (name, value) -> request.header(name, value) }
        return http.send(request.build(), HttpResponse.BodyHandlers.discarding()).statusCode()
    }
}

// Subscriptions come from the browser. Restrict HTTP requests to known push services.
internal fun pushEndpoint(value: String): URI? {
    val uri = runCatching { URI(value) }.getOrNull() ?: return null
    val host = uri.host?.lowercase() ?: return null
    if (uri.scheme != "https" || uri.port != -1 || uri.rawUserInfo != null || uri.rawFragment != null ||
        uri.rawPath.isNullOrEmpty() || value != uri.toASCIIString()) return null
    val knownService = host == "fcm.googleapis.com" || host == "updates.push.services.mozilla.com" ||
        host.endsWith(".push.apple.com") || host.endsWith(".notify.windows.com")
    return uri.takeIf { knownService }
}
