package com.gymtracker.backend.web

import com.gymtracker.backend.database.model.UserEntity
import com.gymtracker.backend.database.model.WorkoutSession
import com.gymtracker.backend.service.PUSH_SUBSCRIPTION_COOKIE
import com.gymtracker.backend.service.RestTimerPush
import com.gymtracker.backend.service.TeamTimePush
import com.gymtracker.backend.service.WebPushSender
import com.interaso.webpush.VapidKeys
import jakarta.persistence.EntityManager
import jakarta.servlet.http.Cookie
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.`when`
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.transaction.annotation.Transactional
import tools.jackson.databind.json.JsonMapper
import java.util.Base64
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

@SpringBootTest(properties = ["exercise-import.on-startup=false"])
@AutoConfigureMockMvc
@Transactional
class PushApiTest {
    @Autowired lateinit var mvc: MockMvc
    @Autowired lateinit var em: EntityManager
    @Autowired lateinit var json: JsonMapper
    @Autowired lateinit var jdbc: JdbcClient
    @Autowired lateinit var teamTimePush: TeamTimePush
    @Autowired lateinit var restPush: RestTimerPush
    @MockitoBean lateinit var sender: WebPushSender

    private val path = "/api/notifications/push"
    private val key = Base64.getUrlEncoder().withoutPadding().encodeToString(VapidKeys.generate().applicationServerKey)
    private val auth = Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(16))

    @BeforeEach
    fun configure() {
        `when`(sender.publicKey).thenReturn(key)
    }

    @Test
    fun `only subscribed teammates receive the proposal and temporary delivery failures can retry`() {
        val owner = newUser()
        val friend = newUser()
        val silent = newUser()
        val outsider = newUser()
        subscribe(owner, endpoint("owner"))
        subscribe(friend, "https://web.push.apple.com/QTest")
        val secondDevice = subscribe(friend, endpoint("second-device"))
        subscribe(outsider, endpoint("outsider"))
        mvc.perform(delete(path).cookie(secondDevice).with(user(friend.email)).with(csrf())).andExpect(status().isNoContent)

        val team = json.readTree(mvc.perform(post("/api/teams").with(user(owner.email)).with(csrf())
            .contentType(MediaType.APPLICATION_JSON).content("""{"name":"Gym"}"""))
            .andExpect(status().isCreated).andReturn().response.contentAsString)
        val teamId = team.path("id").asString()
        val invite = team.path("inviteCode").asString()
        for (member in listOf(friend, silent)) {
            mvc.perform(post("/api/teams/join").with(user(member.email)).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content("""{"inviteCode":"$invite"}"""))
                .andExpect(status().isOk)
        }
        val proposal = post("/api/teams/$teamId/times").with(user(owner.email)).with(csrf())
            .contentType(MediaType.APPLICATION_JSON).content("""{"startsAt":"2030-01-09T08:30:00Z","reason":"Private reason"}""")
        mvc.perform(proposal).andExpect(status().isNoContent)
        mvc.perform(proposal).andExpect(status().isConflict)

        val received = mutableListOf<String>()
        doAnswer {
            received.add(it.getArgument(0))
            val payload = json.readTree(it.getArgument<ByteArray>(3))
            assertEquals(teamId, payload.path("teamId").asString())
            assertEquals("2030-01-09T08:30:00Z", payload.path("startsAt").asString())
            assertEquals(owner.username, payload.path("proposedBy").asString())
            assertTrue(payload.path("reason").isMissingNode)
            if (received.size == 1) 503 else 201
        }.`when`(sender).send(anyString(), anyString(), anyString(), any(ByteArray::class.java) ?: byteArrayOf(), anyString(), anyInt())
        teamTimePush.sendPending()
        assertEquals(listOf("https://web.push.apple.com/QTest"), received)

        jdbc.sql("UPDATE team_time_push_deliveries SET next_attempt_at = now() WHERE team_id = CAST(:teamId AS uuid)")
            .param("teamId", teamId).update()
        teamTimePush.sendPending()
        teamTimePush.sendPending()
        assertEquals(List(2) { "https://web.push.apple.com/QTest" }, received)
    }

    @Test
    fun `push settings require the account and subscriptions end at sign-out`() {
        val friend = newUser()
        val outsider = newUser()
        mvc.perform(get(path)).andExpect(status().isUnauthorized)
        mvc.perform(put(path).with(user(friend.email)).with(csrf()).contentType(MediaType.APPLICATION_JSON)
            .content(subscription("http://127.0.0.1:8080/private"))).andExpect(status().isBadRequest)
        val cookie = subscribe(friend, endpoint("logout"))
        mvc.perform(get(path).cookie(cookie).with(user(friend.email)))
            .andExpect(jsonPath("$.enabled").value(true)).andExpect(jsonPath("$.publicKey").value(key))
            .andExpect(jsonPath("$.browserKey").value(key))
        mvc.perform(get(path).cookie(cookie).with(user(outsider.email))).andExpect(jsonPath("$.enabled").value(false))
        mvc.perform(delete(path).cookie(cookie).with(user(outsider.email)).with(csrf())).andExpect(status().isNoContent)
        mvc.perform(get(path).cookie(cookie).with(user(friend.email))).andExpect(jsonPath("$.enabled").value(true))
        mvc.perform(post("/auth/logout").cookie(cookie).with(user(friend.email)).with(csrf())).andExpect(status().isNoContent)
        mvc.perform(get(path).cookie(cookie).with(user(friend.email))).andExpect(jsonPath("$.enabled").value(false))
    }

    @Test
    fun `rest delivery runs on the server and uses only the timer device`() {
        val owner = newUser()
        val session = WorkoutSession(user = owner, name = "Workout").also { em.persist(it); em.flush() }
        val otherDevice = subscribe(owner, endpoint("other-device"))
        val restEndpoint = "https://web.push.apple.com/RestTest"
        val timer = UUID.randomUUID()
        val timerPath = "$path/rest/timers/$timer"
        fun schedule(delay: Long, cookie: Cookie? = null): Cookie {
            val request = put(timerPath).with(user(owner.email)).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""{"sessionId":${session.id},"delayMillis":$delay,"subscription":${subscription(restEndpoint)}}""")
            if (cookie != null) request.cookie(cookie)
            return assertNotNull(mvc.perform(request).andExpect(status().isNoContent)
                .andReturn().response.getCookie(PUSH_SUBSCRIPTION_COOKIE))
        }

        val received = mutableListOf<String>()
        doAnswer {
            received.add(it.getArgument(0))
            val payload = json.readTree(it.getArgument<ByteArray>(3))
            assertEquals("rest", payload.path("type").asString())
            assertEquals(session.id, payload.path("sessionId").asLong())
            assertEquals(timer.toString(), payload.path("timerId").asString())
            201
        }.`when`(sender).send(anyString(), anyString(), anyString(), any(ByteArray::class.java) ?: byteArrayOf(), anyString(), anyInt())

        val cookie = schedule(60_000)
        mvc.perform(get(path).cookie(cookie).with(user(owner.email)))
            .andExpect(jsonPath("$.enabled").value(false)).andExpect(jsonPath("$.restEnabled").value(true))
        restPush.sendPending()
        assertTrue(received.isEmpty())
        schedule(0, cookie)
        schedule(60_000, cookie)
        restPush.sendPending()
        assertTrue(received.isEmpty())
        schedule(0, cookie)
        restPush.sendPending()
        restPush.sendPending()
        assertEquals(listOf(restEndpoint), received)

        schedule(0, cookie)
        mvc.perform(delete(timerPath).cookie(otherDevice).with(user(owner.email)).with(csrf()))
            .andExpect(status().isNoContent)
        restPush.sendPending()
        assertEquals(List(2) { restEndpoint }, received)
        schedule(0, cookie)
        mvc.perform(delete(timerPath).cookie(cookie).with(user(owner.email)).with(csrf()))
            .andExpect(status().isNoContent)
        restPush.sendPending()
        assertEquals(2, received.size)

        mvc.perform(put(path).cookie(cookie).with(user(owner.email)).with(csrf())
            .contentType(MediaType.APPLICATION_JSON).content(subscription(restEndpoint))).andExpect(status().isNoContent)
        schedule(0, cookie)
        mvc.perform(delete(path).cookie(cookie).with(user(owner.email)).with(csrf())).andExpect(status().isNoContent)
        restPush.sendPending()
        assertEquals(3, received.size)
        mvc.perform(get(path).cookie(cookie).with(user(owner.email)))
            .andExpect(jsonPath("$.enabled").value(false)).andExpect(jsonPath("$.restEnabled").value(true))
        mvc.perform(put(path).cookie(cookie).with(user(owner.email)).with(csrf())
            .contentType(MediaType.APPLICATION_JSON).content(subscription(restEndpoint))).andExpect(status().isNoContent)
        schedule(0, cookie)
        mvc.perform(delete("$path/rest").cookie(cookie).with(user(owner.email)).with(csrf())).andExpect(status().isNoContent)
        restPush.sendPending()
        assertEquals(3, received.size)
        mvc.perform(get(path).cookie(cookie).with(user(owner.email)))
            .andExpect(jsonPath("$.enabled").value(true)).andExpect(jsonPath("$.restEnabled").value(false))

        schedule(0, cookie)
        mvc.perform(post("/auth/logout").cookie(cookie).with(user(owner.email)).with(csrf())).andExpect(status().isNoContent)
        restPush.sendPending()
        assertEquals(3, received.size)
    }

    private fun subscribe(account: UserEntity, endpoint: String): Cookie = assertNotNull(mvc.perform(
        put(path).with(user(account.email)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(subscription(endpoint))
    ).andExpect(status().isNoContent).andReturn().response.getCookie(PUSH_SUBSCRIPTION_COOKIE))

    private fun endpoint(device: String) = "https://fcm.googleapis.com/fcm/send/$device"

    private fun subscription(endpoint: String) = json.writeValueAsString(mapOf(
        "endpoint" to endpoint, "keys" to mapOf("p256dh" to key, "auth" to auth)
    ))

    private fun newUser(): UserEntity {
        val tag = UUID.randomUUID().toString()
        return UserEntity(email = "$tag@test.local", password = "x", username = tag).also {
            em.persist(it)
            em.flush()
        }
    }
}
