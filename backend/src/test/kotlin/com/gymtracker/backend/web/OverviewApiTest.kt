package com.gymtracker.backend.web

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.UserEntity
import jakarta.persistence.EntityManager
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.ResultActions
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.transaction.annotation.Transactional
import tools.jackson.databind.json.JsonMapper
import java.util.UUID

/** Runs against the PostgreSQL database in DB_URL. Each test is rolled back. */
@SpringBootTest(properties = ["exercise-import.on-startup=false"])
@AutoConfigureMockMvc
@Transactional
class OverviewApiTest {

    @Autowired
    lateinit var mvc: MockMvc

    @Autowired
    lateinit var em: EntityManager

    @Autowired
    lateinit var json: JsonMapper

    lateinit var alice: UserEntity
    var squat: Long = 0

    @BeforeEach
    fun setUp() {
        alice = UserEntity(email = "${UUID.randomUUID()}@test.local", password = "x", username = UUID.randomUUID().toString())
            .also { em.persist(it) }
        squat = Exercise(name = "Squat").also { em.persist(it) }.id!!
        em.flush()
    }

    private fun send(builder: MockHttpServletRequestBuilder, body: Any? = null): ResultActions {
        builder.with(user(alice.email).roles("USER")).with(csrf())
        if (body != null) builder.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body))
        return mvc.perform(builder)
    }

    private fun read(result: ResultActions, path: String): Long =
        json.readTree(result.andReturn().response.contentAsString).at(path).asLong()

    private fun createProgram(name: String, vararg days: String): ResultActions = send(
        post("/api/programs"),
        mapOf("name" to name, "workouts" to days.map { mapOf("name" to it, "exercises" to listOf(mapOf("exerciseId" to squat, "sets" to listOf(mapOf<String, Any>())))) })
    ).andExpect(status().isCreated)

    /** Starts and finishes a session of the day. */
    private fun doWorkout(workoutId: Long) {
        val id = read(send(post("/api/sessions"), mapOf("programWorkoutId" to workoutId)).andExpect(status().isCreated), "/id")
        send(post("/api/sessions/$id/finish")).andExpect(status().isOk)
    }

    @Test
    fun `a new user has no active program and no sessions`() {
        send(get("/api/overview"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.activeProgram").doesNotExist())
            .andExpect(jsonPath("$.inProgress").doesNotExist())
            .andExpect(jsonPath("$.recentSessions.length()").value(0))
            .andExpect(jsonPath("$.programCount").value(0))
    }

    @Test
    fun `the next day follows the last finished day and goes back to the first`() {
        val created = createProgram("PPL", "Push", "Pull", "Legs")
            .andExpect(jsonPath("$.active").value(true))
        val push = read(created, "/workouts/0/id")
        val pull = read(created, "/workouts/1/id")
        val legs = read(created, "/workouts/2/id")

        send(get("/api/overview"))
            .andExpect(jsonPath("$.activeProgram.name").value("PPL"))
            .andExpect(jsonPath("$.activeProgram.workouts.length()").value(3))
            .andExpect(jsonPath("$.activeProgram.nextWorkoutId").value(push))

        doWorkout(push)
        send(get("/api/overview")).andExpect(jsonPath("$.activeProgram.nextWorkoutId").value(pull))

        // The user chose another day: the next day follows that day
        doWorkout(legs)
        send(get("/api/overview"))
            .andExpect(jsonPath("$.activeProgram.nextWorkoutId").value(push))
            .andExpect(jsonPath("$.activeProgram.workouts[2].lastDoneAt").exists())
            .andExpect(jsonPath("$.activeProgram.workouts[1].lastDoneAt").doesNotExist())
            .andExpect(jsonPath("$.recentSessions.length()").value(2))
            .andExpect(jsonPath("$.recentSessions[0].name").value("Legs"))

        // A session in progress shows, and it does not move the next day
        val started = read(send(post("/api/sessions"), mapOf("programWorkoutId" to push)), "/id")
        send(get("/api/overview"))
            .andExpect(jsonPath("$.inProgress.id").value(started))
            .andExpect(jsonPath("$.activeProgram.nextWorkoutId").value(push))
    }

    @Test
    fun `one active program at a time, and an archived program is not active`() {
        val first = read(createProgram("First", "A"), "/id")
        // A second program does not take the place of the active program
        val second = read(createProgram("Second", "B").andExpect(jsonPath("$.active").value(false)), "/id")

        send(put("/api/programs/$second/active")).andExpect(status().isOk).andExpect(jsonPath("$.active").value(true))
        em.clear()
        send(get("/api/programs/$first")).andExpect(jsonPath("$.active").value(false))
        send(get("/api/overview")).andExpect(jsonPath("$.activeProgram.id").value(second))

        send(delete("/api/programs/$second/active")).andExpect(status().isOk).andExpect(jsonPath("$.active").value(false))
        send(get("/api/overview"))
            .andExpect(jsonPath("$.activeProgram").doesNotExist())
            .andExpect(jsonPath("$.programCount").value(2))

        // Archive the active program: it is no longer active, and it cannot become active
        send(put("/api/programs/$first/active")).andExpect(status().isOk)
        send(put("/api/programs/$first"), mapOf("name" to "First", "archived" to true, "workouts" to emptyList<Any>()))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.active").value(false))
        send(put("/api/programs/$first/active")).andExpect(status().isConflict)
    }
}
