package com.gymtracker.backend.web

import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import jakarta.servlet.http.HttpSession
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.servlet.HandlerInterceptor
import org.springframework.web.servlet.config.annotation.InterceptorRegistry
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter
import java.security.Principal
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

@RestController
class LiveUpdates(private val jdbc: JdbcClient) : WebMvcConfigurer, HandlerInterceptor {
    private data class Client(val email: String, val tab: String, val session: HttpSession)
    private val streams = ConcurrentHashMap<SseEmitter, Client>()

    @GetMapping("/api/events", produces = ["text/event-stream"])
    fun subscribe(principal: Principal, session: HttpSession, @RequestParam tab: String, response: HttpServletResponse): SseEmitter {
        response.setHeader("X-Accel-Buffering", "no")
        val stream = SseEmitter(0L)
        stream.onCompletion { streams.remove(stream) }
        stream.onError { streams.remove(stream) }
        streams[stream] = Client(principal.name.lowercase(), tab, session)
        stream.send(SseEmitter.event().comment("connected"))
        return stream
    }

    @Scheduled(fixedDelay = 25000)
    fun heartbeat() {
        streams.keys.forEach { send(it, SseEmitter.event().comment("keepalive")) }
    }

    private fun send(stream: SseEmitter, event: SseEmitter.SseEventBuilder) {
        try {
            val client = streams[stream] ?: return
            // A different tab can invalidate this session during logout.
            if (runCatching { client.session.creationTime }.isFailure) {
                streams.remove(stream)
                stream.complete()
                return
            }
            stream.send(event)
        } catch (_: Exception) {
            streams.remove(stream)
        }
    }

    override fun addInterceptors(registry: InterceptorRegistry) {
        registry.addInterceptor(this).addPathPatterns("/api/**")
    }

    // Service transactions have completed when the controller returns.
    override fun afterCompletion(request: HttpServletRequest, response: HttpServletResponse, handler: Any, ex: Exception?) {
        if (streams.isEmpty() || request.method !in setOf("POST", "PUT", "DELETE", "PATCH")) return
        if (ex != null || response.status !in 200..299) return
        val actor = request.userPrincipal?.name?.lowercase() ?: return
        val path = request.requestURI.removePrefix("/api/")
        val team = request.getAttribute("joinedTeam") as? UUID
            ?: path.takeIf { it.startsWith("teams/") && it != "teams/join" }
                ?.split('/')?.get(1)?.let(UUID::fromString)
        val members = if (team == null) emptySet() else jdbc.sql(
            "SELECT lower(u.email) FROM users u JOIN team_members m ON u.id = m.user_id WHERE m.team_id = :team"
        ).param("team", team).query(String::class.java).list().toSet()
        val origin = request.getHeader("X-Live-Tab")
        streams.forEach { (stream, client) ->
            val topic = when {
                client.email == actor && client.tab == origin -> return@forEach
                client.email == actor -> path
                client.email in members -> "teams/$team"
                else -> return@forEach
            }
            send(stream, SseEmitter.event().data(topic))
        }
    }
}
