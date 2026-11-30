package com.gymtracker.backend.web

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.MuscleGroup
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
class CustomExerciseApiTest {

    @Autowired
    lateinit var mvc: MockMvc

    @Autowired
    lateinit var em: EntityManager

    @Autowired
    lateinit var json: JsonMapper

    lateinit var alice: UserEntity
    lateinit var bob: UserEntity

    /** A random prefix, so that the rows in the dev database do not match the searches */
    val tag = "zq" + UUID.randomUUID().toString().take(8)
    lateinit var chest: String
    lateinit var triceps: String

    @BeforeEach
    fun setUp() {
        alice = newUser()
        bob = newUser()
        chest = MuscleGroup(name = "$tag chest").also { em.persist(it) }.name
        triceps = MuscleGroup(name = "$tag triceps").also { em.persist(it) }.name
        em.flush()
    }

    private fun newUser(): UserEntity {
        val id = UUID.randomUUID().toString()
        return UserEntity(email = "$id@test.local", password = "x", username = id).also { em.persist(it) }
    }

    private fun send(builder: MockHttpServletRequestBuilder, as_: UserEntity?, body: Any? = null): ResultActions {
        if (as_ != null) builder.with(user(as_.email).roles("USER"))
        builder.with(csrf())
        if (body != null) builder.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body))
        return mvc.perform(builder)
    }

    private fun create(as_: UserEntity, name: String = "$tag Cable Press"): Long {
        val result = send(
            post("/api/exercises"), as_,
            mapOf(
                "name" to "  $name  ",
                "primaryMuscles" to listOf(chest),
                "secondaryMuscles" to listOf(triceps),
                "equipment" to "CABLE",
                "instructions" to "Step one.\nStep two."
            )
        ).andExpect(status().isCreated)
        return json.readTree(result.andReturn().response.contentAsString).at("/id").asLong()
    }

    private fun search(as_: UserEntity?) = send(get("/api/exercises").param("q", tag), as_)

    private fun programWith(exerciseId: Long) = mapOf(
        "name" to "P",
        "workouts" to listOf(
            mapOf(
                "name" to "A",
                "exercises" to listOf(
                    mapOf("exerciseId" to exerciseId, "restSeconds" to 60, "sets" to listOf(mapOf("targetReps" to 5)))
                )
            )
        )
    )

    @Test
    fun `only the owner sees a custom exercise`() {
        val id = create(alice)

        search(alice)
            .andExpect(jsonPath("$.page.totalElements").value(1))
            .andExpect(jsonPath("$.content[0].id").value(id))
            .andExpect(jsonPath("$.content[0].name").value("$tag Cable Press"))
            .andExpect(jsonPath("$.content[0].custom").value(true))
            .andExpect(jsonPath("$.content[0].primaryMuscles[0]").value(chest))
            .andExpect(jsonPath("$.content[0].secondaryMuscles[0]").value(triceps))
            .andExpect(jsonPath("$.content[0].equipment").value("CABLE"))

        search(bob).andExpect(jsonPath("$.page.totalElements").value(0))
        search(null).andExpect(status().isOk).andExpect(jsonPath("$.page.totalElements").value(0))
    }

    @Test
    fun `custom exercises come first, then the catalog, each A to Z`() {
        em.persist(Exercise(name = "$tag Aaa catalog"))
        em.persist(Exercise(name = "$tag Bbb catalog"))
        em.flush()
        create(alice, "$tag Zzz custom")
        create(alice, "$tag Yyy custom")

        send(get("/api/exercises").param("q", tag).param("sort", "name,asc").param("size", "3"), alice)
            .andExpect(jsonPath("$.page.totalElements").value(4))
            .andExpect(jsonPath("$.content[0].name").value("$tag Yyy custom"))
            .andExpect(jsonPath("$.content[1].name").value("$tag Zzz custom"))
            .andExpect(jsonPath("$.content[2].name").value("$tag Aaa catalog"))

        send(get("/api/exercises").param("q", tag).param("source", "CUSTOM"), alice)
            .andExpect(jsonPath("$.page.totalElements").value(2))
            .andExpect(jsonPath("$.content[0].custom").value(true))
        send(get("/api/exercises").param("q", tag).param("source", "CATALOG"), alice)
            .andExpect(jsonPath("$.page.totalElements").value(2))
            .andExpect(jsonPath("$.content[0].custom").value(false))
        // Another user has no custom exercises
        send(get("/api/exercises").param("q", tag).param("source", "CUSTOM"), bob)
            .andExpect(jsonPath("$.page.totalElements").value(0))
        send(get("/api/exercises").param("source", "OTHER"), alice).andExpect(status().isBadRequest)
    }

    @Test
    fun `requires a name and a known primary muscle`() {
        send(post("/api/exercises"), alice, mapOf("name" to " ", "primaryMuscles" to emptyList<String>()))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors.name").exists())
            .andExpect(jsonPath("$.fieldErrors.primaryMuscles").exists())

        send(post("/api/exercises"), alice, mapOf("name" to "X", "primaryMuscles" to listOf("$tag wings")))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors['primaryMuscles[0]']").value("This muscle does not exist."))

        send(
            post("/api/exercises"), alice,
            mapOf("name" to "X", "primaryMuscles" to listOf(chest), "secondaryMuscles" to listOf(triceps, chest.uppercase()))
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors['secondaryMuscles[1]']").value("This muscle is already a primary muscle."))

        send(post("/api/exercises"), null, mapOf("name" to "X", "primaryMuscles" to listOf(chest)))
            .andExpect(status().isUnauthorized)
    }

    @Test
    fun `the owner edits and deletes, other users get 404`() {
        val id = create(alice)
        val edited = mapOf("name" to "$tag Fly", "primaryMuscles" to listOf(triceps), "level" to "EXPERT")

        send(put("/api/exercises/$id"), bob, edited).andExpect(status().isNotFound)
        send(delete("/api/exercises/$id"), bob).andExpect(status().isNotFound)

        send(put("/api/exercises/$id"), alice, edited)
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.name").value("$tag Fly"))
            .andExpect(jsonPath("$.primaryMuscles[0]").value(triceps))
            .andExpect(jsonPath("$.secondaryMuscles").isEmpty)
            .andExpect(jsonPath("$.equipment").doesNotExist())
            .andExpect(jsonPath("$.level").value("EXPERT"))

        send(delete("/api/exercises/$id"), alice).andExpect(status().isNoContent)
        search(alice).andExpect(jsonPath("$.page.totalElements").value(0))
    }

    @Test
    fun `other users cannot use a custom exercise in programs, sessions or settings`() {
        val id = create(alice)

        send(post("/api/programs"), bob, programWith(id))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors['workouts[0].exercises[0].exerciseId']").exists())

        val session = json.readTree(
            send(post("/api/sessions"), bob, emptyMap<String, Any>()).andReturn().response.contentAsString
        ).at("/id").asLong()
        send(
            put("/api/sessions/$session"), bob,
            mapOf("name" to "W", "exercises" to listOf(mapOf("exerciseId" to id, "sets" to emptyList<Any>())))
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors['exercises[0].exerciseId']").exists())

        send(get("/api/exercises/$id/settings"), bob).andExpect(status().isNotFound)

        // The owner can use it everywhere
        send(post("/api/programs"), alice, programWith(id)).andExpect(status().isCreated)
        send(get("/api/exercises/$id/settings"), alice).andExpect(status().isOk)
    }

    @Test
    fun `cannot delete an exercise that a program uses`() {
        val id = create(alice)
        val program = json.readTree(
            send(post("/api/programs"), alice, programWith(id)).andReturn().response.contentAsString
        ).at("/id").asLong()

        send(delete("/api/exercises/$id"), alice)
            .andExpect(status().isConflict)
            .andExpect(jsonPath("$.detail").value("A program or a logged workout uses this exercise. Remove it from them first."))

        send(delete("/api/programs/$program"), alice).andExpect(status().isNoContent)
        send(delete("/api/exercises/$id"), alice).andExpect(status().isNoContent)
    }
}
