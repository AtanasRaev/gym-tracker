package com.gymtracker.backend.web

import com.gymtracker.backend.database.model.UserEntity
import jakarta.persistence.EntityManager
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.transaction.annotation.Transactional
import tools.jackson.databind.json.JsonMapper
import java.util.UUID

@SpringBootTest(properties = ["exercise-import.on-startup=false"])
@AutoConfigureMockMvc
@Transactional
class TeamApiTest {
    @Autowired
    lateinit var mvc: MockMvc

    @Autowired
    lateinit var em: EntityManager

    @Autowired
    lateinit var json: JsonMapper

    @Test
    fun `members join with an invite and only members can read the team`() {
        val owner = newUser()
        val friends = List(7) { newUser() }
        val outsider = newUser()
        em.flush()

        val response = mvc.perform(
            post("/api/teams").with(user(owner.email).roles("USER")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""{"name":" Morning gym "}""")
        ).andExpect(status().isCreated)
            .andExpect(jsonPath("$.name").value("Morning gym"))
            .andExpect(jsonPath("$.ownerId").value(owner.id.toString()))
            .andExpect(jsonPath("$.members.length()").value(1))
            .andReturn().response.contentAsString
        val team = json.readTree(response)
        val teamPath = "/api/teams/${team.path("id").asString()}"
        val inviteCode = team.path("inviteCode").asString()

        mvc.perform(get(teamPath)).andExpect(status().isUnauthorized)
        mvc.perform(get(teamPath).with(user(outsider.email).roles("USER"))).andExpect(status().isNotFound)
        mvc.perform(get("/api/teams").with(user(outsider.email).roles("USER")))
            .andExpect(status().isOk).andExpect(jsonPath("$.length()").value(0))
        join(outsider, UUID.randomUUID().toString()).andExpect(status().isNotFound)

        friends.forEach { friend ->
            join(friend, inviteCode).andExpect(status().isOk)
                .andExpect(jsonPath("$.inviteCode").doesNotExist())
        }
        join(friends.first(), inviteCode).andExpect(status().isOk)
            .andExpect(jsonPath("$.members.length()").value(8))

        mvc.perform(get(teamPath).with(user(friends.last().email).roles("USER")))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.members.length()").value(8))
            .andExpect(jsonPath("$.inviteCode").doesNotExist())
        mvc.perform(get("/api/teams").with(user(friends.last().email).roles("USER")))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[0].name").value("Morning gym"))
            .andExpect(jsonPath("$[0].memberCount").value(8))
    }

    @Test
    fun `members can pick different times on one day and can withdraw their attendance`() {
        val owner = newUser()
        val friend = newUser()
        val outsider = newUser()
        em.flush()
        val team = json.readTree(mvc.perform(
            post("/api/teams").with(user(owner.email).roles("USER")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content("""{"name":"Weekly gym"}""")
        ).andExpect(status().isCreated).andReturn().response.contentAsString)
        join(friend, team.path("inviteCode").asString()).andExpect(status().isOk)
        val times = "/api/teams/${team.path("id").asString()}/times"
        val week = get(times).param("from", "2030-01-07T00:00:00Z").param("until", "2030-01-14T00:00:00Z")
        fun propose(account: UserEntity, start: String, reason: String? = null) =
            mvc.perform(post(times).with(user(account.email).roles("USER")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(mapOf("startsAt" to start, "reason" to reason))))
        propose(owner, "2030-01-09T08:30:00Z").andExpect(status().isNoContent)
        propose(friend, "2030-01-09T18:00:00Z", "After work").andExpect(status().isNoContent)
        propose(friend, "2030-01-09T19:00:00+01:00").andExpect(status().isConflict)
        propose(outsider, "2030-01-10T18:00:00Z").andExpect(status().isNotFound)
        val options = json.readTree(mvc.perform(week.with(user(friend.email).roles("USER")))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(2))
            .andExpect(jsonPath("$[0].attendees.length()").value(0))
            .andExpect(jsonPath("$[1].reason").value("After work")).andReturn().response.contentAsString)
        val first = "$times/${options[0].path("id").asString()}/attendance"
        val second = "$times/${options[1].path("id").asString()}/attendance"
        mvc.perform(put(first).with(user(outsider.email).roles("USER")).with(csrf())).andExpect(status().isNotFound)
        repeat(2) {
            mvc.perform(put(first).with(user(owner.email).roles("USER")).with(csrf())).andExpect(status().isNoContent)
        }
        mvc.perform(put(second).with(user(friend.email).roles("USER")).with(csrf())).andExpect(status().isNoContent)
        mvc.perform(week.with(user(owner.email).roles("USER")))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[0].attendees.length()").value(1))
            .andExpect(jsonPath("$[0].attendees[0].username").value(owner.username))
            .andExpect(jsonPath("$[1].attendees[0].username").value(friend.username))
        mvc.perform(delete(second).with(user(friend.email).roles("USER")).with(csrf())).andExpect(status().isNoContent)
        mvc.perform(week.with(user(owner.email).roles("USER")))
            .andExpect(jsonPath("$[0].attendees.length()").value(1))
            .andExpect(jsonPath("$[1].attendees.length()").value(0))
    }

    private fun join(account: UserEntity, inviteCode: String) = mvc.perform(
        post("/api/teams/join").with(user(account.email).roles("USER")).with(csrf())
            .contentType(MediaType.APPLICATION_JSON)
            .content(json.writeValueAsString(mapOf("inviteCode" to inviteCode)))
    )

    private fun newUser(): UserEntity {
        val tag = UUID.randomUUID().toString()
        return UserEntity(email = "$tag@test.local", password = "x", username = tag).also(em::persist)
    }
}
