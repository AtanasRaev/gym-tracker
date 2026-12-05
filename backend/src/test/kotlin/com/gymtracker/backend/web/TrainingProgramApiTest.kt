package com.gymtracker.backend.web

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.UserEntity
import com.gymtracker.backend.database.model.UserExerciseSetting
import com.gymtracker.backend.database.model.enums.SettingUnit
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
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.transaction.annotation.Transactional
import tools.jackson.databind.json.JsonMapper
import java.math.BigDecimal
import java.util.UUID

/** Runs against the PostgreSQL database in DB_URL. Each test is rolled back. */
@SpringBootTest(properties = ["exercise-import.on-startup=false"])
@AutoConfigureMockMvc
@Transactional
class TrainingProgramApiTest {

    @Autowired
    lateinit var mvc: MockMvc

    @Autowired
    lateinit var em: EntityManager

    @Autowired
    lateinit var json: JsonMapper

    lateinit var alice: UserEntity
    lateinit var bob: UserEntity
    var squat: Long = 0
    var bench: Long = 0

    @BeforeEach
    fun setUp() {
        alice = newUser()
        bob = newUser()
        squat = Exercise(name = "Squat").also { em.persist(it) }.id!!
        bench = Exercise(name = "Bench Press").also { em.persist(it) }.id!!
        em.flush()
    }

    private fun newUser(): UserEntity {
        val tag = UUID.randomUUID().toString()
        return UserEntity(email = "$tag@test.local", password = "x", username = tag).also { em.persist(it) }
    }

    private fun send(builder: org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder, as_: UserEntity, body: Any? = null): ResultActions {
        builder.with(user(as_.email).roles("USER")).with(csrf())
        if (body != null) builder.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body))
        return mvc.perform(builder)
    }

    private fun readId(result: ResultActions, path: String): Long =
        json.readTree(result.andReturn().response.contentAsString).at(path).asLong()

    private fun fullProgram() = mapOf(
        "name" to "  PPL  ",
        "workouts" to listOf(
            mapOf(
                "name" to "Legs",
                "exercises" to listOf(
                    mapOf(
                        "exerciseId" to squat, "restSeconds" to 180,
                        "sets" to listOf(mapOf("targetReps" to 5, "targetKg" to 100), mapOf("targetReps" to 5))
                    )
                )
            ),
            mapOf("name" to "Push", "exercises" to listOf(mapOf("exerciseId" to bench, "sets" to listOf(mapOf("targetReps" to 8)))))
        )
    )

    @Test
    fun `creates a program and returns the full tree in order`() {
        send(post("/api/programs"), alice, fullProgram())
            .andExpect(status().isCreated)
            .andExpect(jsonPath("$.name").value("PPL"))
            .andExpect(jsonPath("$.workouts[0].name").value("Legs"))
            .andExpect(jsonPath("$.workouts[0].position").value(0))
            .andExpect(jsonPath("$.workouts[1].name").value("Push"))
            .andExpect(jsonPath("$.workouts[0].exercises[0].exerciseName").value("Squat"))
            .andExpect(jsonPath("$.workouts[0].exercises[0].sets.length()").value(2))
            .andExpect(jsonPath("$.workouts[0].exercises[0].sets[0].targetKg").value(100))
            .andExpect(jsonPath("$.workouts[0].exercises[0].sets[1].targetKg").doesNotExist())

        send(get("/api/programs"), alice)
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].workoutCount").value(2))
    }

    @Test
    fun `update keeps workout ids, reorders, adds and removes items`() {
        val created = send(post("/api/programs"), alice, fullProgram())
        val programId = readId(created, "/id")
        val legsId = readId(created, "/workouts/0/id")
        val pushId = readId(created, "/workouts/1/id")
        em.clear()

        // Push first, Legs second, a new workout last. Legs loses its second set.
        val body = mapOf(
            "name" to "PPL v2",
            "workouts" to listOf(
                mapOf("id" to pushId, "name" to "Push", "exercises" to emptyList<Any>()),
                mapOf(
                    "id" to legsId, "name" to "Legs",
                    "exercises" to listOf(mapOf("exerciseId" to squat, "sets" to listOf(mapOf("targetReps" to 3, "targetKg" to 110))))
                ),
                mapOf("name" to "Pull")
            )
        )
        send(put("/api/programs/$programId"), alice, body)
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.name").value("PPL v2"))
            .andExpect(jsonPath("$.workouts[0].id").value(pushId))
            .andExpect(jsonPath("$.workouts[0].exercises.length()").value(0))
            .andExpect(jsonPath("$.workouts[1].id").value(legsId))
            .andExpect(jsonPath("$.workouts[1].position").value(1))
            .andExpect(jsonPath("$.workouts[1].exercises[0].sets.length()").value(1))
            .andExpect(jsonPath("$.workouts[1].exercises[0].sets[0].targetReps").value(3))
            .andExpect(jsonPath("$.workouts[2].name").value("Pull"))
    }

    @Test
    fun `rejects an id that is not part of the program`() {
        val programId = readId(send(post("/api/programs"), alice, fullProgram()), "/id")
        val otherWorkoutId = readId(send(post("/api/programs"), alice, fullProgram()), "/workouts/0/id")

        send(put("/api/programs/$programId"), alice, mapOf("name" to "X", "workouts" to listOf(mapOf("id" to otherWorkoutId, "name" to "Legs"))))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors['workouts[0].id']").exists())
    }

    @Test
    fun `rejects an unknown exercise and invalid fields`() {
        send(
            post("/api/programs"), alice,
            mapOf("name" to "X", "workouts" to listOf(mapOf("name" to "A", "exercises" to listOf(mapOf("exerciseId" to -1)))))
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors['workouts[0].exercises[0].exerciseId']").value("This exercise does not exist."))

        send(
            post("/api/programs"), alice,
            mapOf(
                "name" to " ",
                "workouts" to listOf(mapOf("name" to "A", "exercises" to listOf(mapOf("exerciseId" to squat, "sets" to listOf(mapOf("targetReps" to 0))))))
            )
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors.name").exists())
            .andExpect(jsonPath("$.fieldErrors['workouts[0].exercises[0].sets[0].targetReps']").exists())
    }

    @Test
    fun `another user gets 404 and cannot change or delete the program`() {
        val programId = readId(send(post("/api/programs"), alice, fullProgram()), "/id")

        send(get("/api/programs/$programId"), bob).andExpect(status().isNotFound)
        send(put("/api/programs/$programId"), bob, mapOf("name" to "Mine")).andExpect(status().isNotFound)
        send(delete("/api/programs/$programId"), bob).andExpect(status().isNotFound)
        send(get("/api/programs"), bob).andExpect(jsonPath("$.length()").value(0))

        send(delete("/api/programs/$programId"), alice).andExpect(status().isNoContent)
        send(get("/api/programs/$programId"), alice).andExpect(status().isNotFound)
    }

    @Test
    fun `saves sets without reps, so that a program plans only the number of sets`() {
        val created = send(
            post("/api/programs"), alice,
            mapOf("name" to "PPL", "workouts" to listOf(mapOf("name" to "Push", "exercises" to listOf(mapOf("exerciseId" to squat, "sets" to listOf(mapOf<String, Any>(), mapOf(), mapOf()))))))
        )
            .andExpect(status().isCreated)
            .andExpect(jsonPath("$.workouts[0].exercises[0].sets.length()").value(3))
            .andExpect(jsonPath("$.workouts[0].exercises[0].sets[0].targetReps").doesNotExist())
        val workoutId = readId(created, "/workouts/0/id")
        em.clear()

        send(post("/api/sessions"), alice, mapOf("programWorkoutId" to workoutId))
            .andExpect(status().isCreated)
            .andExpect(jsonPath("$.exercises[0].sets.length()").value(3))
            .andExpect(jsonPath("$.exercises[0].sets[0].targetReps").doesNotExist())
            .andExpect(jsonPath("$.exercises[0].sets[0].reps").doesNotExist())
    }

    @Test
    fun `shows the machine settings of the user on each exercise and alternate`() {
        val squatExercise = em.find(Exercise::class.java, squat)
        val benchExercise = em.find(Exercise::class.java, bench)
        em.persist(UserExerciseSetting(user = alice, exercise = squatExercise, name = "Seat", value = BigDecimal("5"), unit = SettingUnit.POSITION, position = 0))
        em.persist(UserExerciseSetting(user = alice, exercise = benchExercise, name = "Backrest", value = BigDecimal("30"), unit = SettingUnit.DEGREES, position = 0))
        // Another user's setting does not show
        em.persist(UserExerciseSetting(user = bob, exercise = squatExercise, name = "Pad", value = BigDecimal("2"), unit = SettingUnit.POSITION, position = 0))
        em.flush()

        val slot = mapOf(
            "exerciseId" to squat, "sets" to listOf(mapOf<String, Any>()),
            "alternates" to listOf(mapOf("exerciseId" to bench, "sets" to listOf(mapOf<String, Any>())))
        )
        val programId = readId(
            send(post("/api/programs"), alice, mapOf("name" to "P", "workouts" to listOf(mapOf("name" to "A", "exercises" to listOf(slot)))))
                .andExpect(status().isCreated)
                .andExpect(jsonPath("$.workouts[0].exercises[0].settings.length()").value(1)),
            "/id"
        )
        em.clear()

        send(get("/api/programs/$programId"), alice)
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.workouts[0].exercises[0].settings.length()").value(1))
            .andExpect(jsonPath("$.workouts[0].exercises[0].settings[0].name").value("Seat"))
            .andExpect(jsonPath("$.workouts[0].exercises[0].settings[0].value").value(5))
            .andExpect(jsonPath("$.workouts[0].exercises[0].alternates[0].settings[0].name").value("Backrest"))
            .andExpect(jsonPath("$.workouts[0].exercises[0].alternates[0].settings[0].unit").value("DEGREES"))
    }

    @Test
    fun `saves alternates with their own sets and keeps their ids on update`() {
        val slot = mapOf(
            "exerciseId" to squat, "sets" to listOf(mapOf("targetReps" to 8)),
            "alternates" to listOf(mapOf("exerciseId" to bench, "restSeconds" to 90, "sets" to listOf(mapOf("targetReps" to 10), mapOf("targetReps" to 10))))
        )
        val created = send(post("/api/programs"), alice, mapOf("name" to "PPL", "workouts" to listOf(mapOf("name" to "Push", "exercises" to listOf(slot)))))
            .andExpect(status().isCreated)
            .andExpect(jsonPath("$.workouts[0].exercises.length()").value(1))
            .andExpect(jsonPath("$.workouts[0].exercises[0].exerciseName").value("Squat"))
            .andExpect(jsonPath("$.workouts[0].exercises[0].alternates.length()").value(1))
            .andExpect(jsonPath("$.workouts[0].exercises[0].alternates[0].exerciseName").value("Bench Press"))
            .andExpect(jsonPath("$.workouts[0].exercises[0].alternates[0].position").value(1))
            .andExpect(jsonPath("$.workouts[0].exercises[0].alternates[0].restSeconds").value(90))
            .andExpect(jsonPath("$.workouts[0].exercises[0].alternates[0].sets.length()").value(2))
        val programId = readId(created, "/id")
        val workoutId = readId(created, "/workouts/0/id")
        val slotId = readId(created, "/workouts/0/exercises/0/id")
        val alternateId = readId(created, "/workouts/0/exercises/0/alternates/0/id")
        em.clear()

        // Keep B, add C
        val updated = mapOf(
            "exerciseId" to squat, "id" to slotId, "sets" to listOf(mapOf("targetReps" to 8)),
            "alternates" to listOf(
                mapOf("id" to alternateId, "exerciseId" to bench, "sets" to listOf(mapOf("targetReps" to 12))),
                mapOf("exerciseId" to squat, "sets" to listOf(mapOf("targetReps" to 5)))
            )
        )
        send(put("/api/programs/$programId"), alice, mapOf("name" to "PPL", "workouts" to listOf(mapOf("id" to workoutId, "name" to "Push", "exercises" to listOf(updated)))))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.workouts[0].exercises[0].id").value(slotId))
            .andExpect(jsonPath("$.workouts[0].exercises[0].alternates[0].id").value(alternateId))
            .andExpect(jsonPath("$.workouts[0].exercises[0].alternates[0].sets[0].targetReps").value(12))
            .andExpect(jsonPath("$.workouts[0].exercises[0].alternates[1].position").value(2))
        em.clear()

        // Remove the whole slot. The alternates go with it.
        send(put("/api/programs/$programId"), alice, mapOf("name" to "PPL", "workouts" to listOf(mapOf("id" to workoutId, "name" to "Push"))))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.workouts[0].exercises.length()").value(0))
    }

    @Test
    fun `rejects nested alternates, a fourth variant and an unknown alternate exercise`() {
        fun program(alternates: List<Any>) = mapOf(
            "name" to "P",
            "workouts" to listOf(mapOf("name" to "Push", "exercises" to listOf(mapOf("exerciseId" to squat, "alternates" to alternates))))
        )
        send(post("/api/programs"), alice, program(listOf(mapOf("exerciseId" to bench, "alternates" to listOf(mapOf("exerciseId" to squat))))))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors['workouts[0].exercises[0].alternates[0].alternates']").exists())
        send(post("/api/programs"), alice, program(List(3) { mapOf("exerciseId" to bench) }))
            .andExpect(status().isBadRequest)
        send(post("/api/programs"), alice, program(listOf(mapOf("exerciseId" to 999_999_999))))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors['workouts[0].exercises[0].alternates[0].exerciseId']").exists())
    }

    @Test
    fun `requires a login`() {
        mvc.perform(get("/api/programs")).andExpect(status().isUnauthorized)
    }
}
