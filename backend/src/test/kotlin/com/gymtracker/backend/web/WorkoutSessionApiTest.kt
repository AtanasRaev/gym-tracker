package com.gymtracker.backend.web

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.ExerciseImage
import com.gymtracker.backend.database.model.ProgramExercise
import com.gymtracker.backend.database.model.ProgramSet
import com.gymtracker.backend.database.model.ProgramWorkout
import com.gymtracker.backend.database.model.SessionExercise
import com.gymtracker.backend.database.model.SessionSet
import com.gymtracker.backend.database.model.TrainingProgram
import com.gymtracker.backend.database.model.UserEntity
import com.gymtracker.backend.database.model.UserExerciseSetting
import com.gymtracker.backend.database.model.WorkoutSession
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.transaction.annotation.Transactional
import tools.jackson.databind.json.JsonMapper
import java.math.BigDecimal
import java.time.Duration
import java.time.Instant
import java.util.UUID

/** Runs against the PostgreSQL database in DB_URL. Each test is rolled back. */
@SpringBootTest(properties = ["exercise-import.on-startup=false"])
@AutoConfigureMockMvc
@Transactional
class WorkoutSessionApiTest {

    @Autowired
    lateinit var mvc: MockMvc

    @Autowired
    lateinit var em: EntityManager

    @Autowired
    lateinit var json: JsonMapper

    lateinit var alice: UserEntity
    lateinit var bob: UserEntity
    lateinit var squat: Exercise
    lateinit var bench: Exercise
    lateinit var legsA: ProgramWorkout

    @BeforeEach
    fun setUp() {
        alice = newUser()
        bob = newUser()
        squat = Exercise(name = "Squat").also { em.persist(it) }
        bench = Exercise(name = "Bench Press").also { em.persist(it) }

        val program = TrainingProgram(user = alice, name = "PPL")
        legsA = ProgramWorkout(program = program, name = "Legs A", position = 0)
        val plannedSquat = ProgramExercise(workout = legsA, exercise = squat, position = 0)
        plannedSquat.sets += ProgramSet(programExercise = plannedSquat, position = 0, targetReps = 5, targetKg = BigDecimal("100"))
        plannedSquat.sets += ProgramSet(programExercise = plannedSquat, position = 1, targetReps = 5, targetKg = BigDecimal("100"))
        legsA.exercises += plannedSquat
        program.workouts += legsA
        em.persist(program)
        em.flush()
    }

    private fun newUser(): UserEntity {
        val tag = UUID.randomUUID().toString()
        return UserEntity(email = "$tag@test.local", password = "x", username = tag).also { em.persist(it) }
    }

    /** Saves an earlier session. Each set is (reps, kg, completed). */
    private fun history(
        owner: UserEntity, name: String, daysAgo: Long, finished: Boolean,
        exercise: Exercise, sets: List<Triple<Int, String, Boolean>>
    ): WorkoutSession {
        val start = Instant.now().minus(Duration.ofDays(daysAgo))
        val session = WorkoutSession(
            user = owner, name = name, startedAt = start,
            finishedAt = if (finished) start.plus(Duration.ofHours(1)) else null
        )
        val se = SessionExercise(session = session, exercise = exercise, position = 0)
        sets.forEachIndexed { i, (reps, kg, done) ->
            se.sets += SessionSet(
                sessionExercise = se, position = i, reps = reps, kg = BigDecimal(kg),
                completedAt = if (done) start else null
            )
        }
        session.exercises += se
        em.persist(session)
        return session
    }

    private fun send(builder: MockHttpServletRequestBuilder, as_: UserEntity, body: Any? = null): ResultActions {
        builder.with(user(as_.email).roles("USER")).with(csrf())
        if (body != null) builder.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body))
        return mvc.perform(builder)
    }

    private fun tree(result: ResultActions) = json.readTree(result.andReturn().response.contentAsString)

    @Test
    fun `a successful write updates only the other tabs of the same user`() {
        fun listen(account: UserEntity, tab: String) =
            send(get("/api/events").param("tab", tab), account).andExpect(status().isOk).andReturn()

        val origin = listen(alice, "one")
        val other = listen(alice, "two")
        val unrelated = listen(bob, "three")
        send(post("/api/sessions").header("X-Live-Tab", "one"), alice, mapOf("name" to "Quick"))
            .andExpect(status().isCreated)
        check("data: sessions" in other.response.contentAsString)
        check("data:" !in origin.response.contentAsString)
        check("data:" !in unrelated.response.contentAsString)
        listOf(origin, other, unrelated).forEach { it.request.asyncContext?.complete() }
    }

    @Test
    fun `start copies the plan and shows the last time of each exercise from any workout`() {
        val imageId = UUID.randomUUID()
        val setupImage = "https://example.test/squat-setup.jpg"
        val finishImage = "https://example.test/squat-finish.jpg"
        squat.images += ExerciseImage(publicId = "$imageId-finish", url = finishImage, position = 1)
        squat.images += ExerciseImage(publicId = "$imageId-setup", url = setupImage, position = 0)
        history(alice, "Legs B", daysAgo = 9, finished = true, exercise = squat, sets = listOf(Triple(5, "90", true)))
        // The latest finished session with squat. The set that was not completed is left out.
        history(
            alice, "Legs B", daysAgo = 3, finished = true, exercise = squat,
            sets = listOf(Triple(5, "97.5", true), Triple(4, "97.5", true), Triple(3, "97.5", false))
        )
        // Not finished, so it does not count
        history(alice, "Legs A", daysAgo = 1, finished = false, exercise = squat, sets = listOf(Triple(1, "200", true)))
        // Another user
        history(bob, "Legs", daysAgo = 2, finished = true, exercise = squat, sets = listOf(Triple(1, "300", true)))
        em.persist(UserExerciseSetting(user = alice, exercise = squat, name = "Rack", value = BigDecimal("7"), unit = SettingUnit.POSITION, position = 0))
        em.flush()
        em.clear()

        send(post("/api/sessions"), alice, mapOf("programWorkoutId" to legsA.id))
            .andExpect(status().isCreated)
            .andExpect(jsonPath("$.name").value("Legs A"))
            .andExpect(jsonPath("$.finishedAt").doesNotExist())
            .andExpect(jsonPath("$.exercises[0].exerciseName").value("Squat"))
            .andExpect(jsonPath("$.exercises[0].imageUrls[0]").value(setupImage))
            .andExpect(jsonPath("$.exercises[0].imageUrls[1]").value(finishImage))
            .andExpect(jsonPath("$.exercises[0].sets.length()").value(2))
            .andExpect(jsonPath("$.exercises[0].sets[0].targetReps").value(5))
            .andExpect(jsonPath("$.exercises[0].sets[0].reps").isEmpty())
            .andExpect(jsonPath("$.exercises[0].sets[0].kg").isEmpty())
            .andExpect(jsonPath("$.exercises[0].sets[0].completed").value(false))
            .andExpect(jsonPath("$.exercises[0].previous.sessionName").value("Legs B"))
            .andExpect(jsonPath("$.exercises[0].previous.sets.length()").value(2))
            .andExpect(jsonPath("$.exercises[0].previous.sets[0].kg").value(97.5))
            .andExpect(jsonPath("$.exercises[0].previous.sets[1].reps").value(4))
            .andExpect(jsonPath("$.exercises[0].settings[0].name").value("Rack"))
    }

    @Test
    fun `an old session compares with the sessions before it only`() {
        val old = history(alice, "Legs", daysAgo = 5, finished = true, exercise = squat, sets = listOf(Triple(5, "80", true)))
        history(alice, "Legs", daysAgo = 2, finished = true, exercise = squat, sets = listOf(Triple(5, "85", true)))
        em.flush()
        em.clear()

        send(get("/api/sessions/${old.id}"), alice)
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.exercises[0].previous").doesNotExist())
    }

    @Test
    fun `logs sets, adds an exercise and finishes the session`() {
        val started = tree(send(post("/api/sessions"), alice, mapOf("programWorkoutId" to legsA.id)))
        val id = started.at("/id").asLong()
        val exId = started.at("/exercises/0/id").asLong()
        val set0 = started.at("/exercises/0/sets/0/id").asLong()
        val set1 = started.at("/exercises/0/sets/1/id").asLong()

        val body = mapOf(
            "name" to "Legs A",
            "exercises" to listOf(
                mapOf(
                    "id" to exId, "exerciseId" to squat.id,
                    "sets" to listOf(
                        mapOf("id" to set0, "reps" to 5, "kg" to 102.5, "completed" to true),
                        mapOf("id" to set1, "reps" to 5, "kg" to 100)
                    )
                ),
                mapOf("exerciseId" to bench.id, "sets" to listOf(mapOf("reps" to 10, "kg" to 0, "completed" to true)))
            )
        )
        val saved = tree(
            send(put("/api/sessions/$id"), alice, body)
                .andExpect(status().isOk)
                .andExpect(jsonPath("$.exercises[0].sets[0].completed").value(true))
                .andExpect(jsonPath("$.exercises[0].sets[0].kg").value(102.5))
                .andExpect(jsonPath("$.exercises[0].sets[1].completed").value(false))
                .andExpect(jsonPath("$.exercises[1].exerciseName").value("Bench Press"))
                .andExpect(jsonPath("$.exercises[1].imageUrls").isEmpty())
        )
        val firstCompletedAt = saved.at("/exercises/0/sets/0/completedAt").asString()

        // Sending the same completed set again keeps its completion time
        send(put("/api/sessions/$id"), alice, body)
            .andExpect(jsonPath("$.exercises[0].sets[0].completedAt").value(firstCompletedAt))

        val finishedAt = tree(send(post("/api/sessions/$id/finish"), alice).andExpect(status().isOk)).at("/finishedAt").asString()
        send(post("/api/sessions/$id/finish"), alice).andExpect(jsonPath("$.finishedAt").value(finishedAt))

        send(get("/api/sessions"), alice)
            .andExpect(jsonPath("$[0].id").value(id))
            .andExpect(jsonPath("$[0].completedSetCount").value(2))
    }

    @Test
    fun `rejects a completed set without weight`() {
        val id = tree(send(post("/api/sessions"), alice, mapOf("name" to "Quick"))).at("/id").asLong()

        send(
            put("/api/sessions/$id"), alice,
            mapOf("name" to "Quick", "exercises" to listOf(mapOf("exerciseId" to bench.id, "sets" to listOf(mapOf("reps" to 10, "completed" to true)))))
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors['exercises[0].sets[0].kg']").exists())
    }

    @Test
    fun `another user cannot use the workout or the session`() {
        send(post("/api/sessions"), bob, mapOf("programWorkoutId" to legsA.id))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors.programWorkoutId").exists())

        val id = tree(send(post("/api/sessions"), alice, mapOf("programWorkoutId" to legsA.id))).at("/id").asLong()
        send(get("/api/sessions/$id"), bob).andExpect(status().isNotFound)
        send(post("/api/sessions/$id/finish"), bob).andExpect(status().isNotFound)
        send(delete("/api/sessions/$id"), bob).andExpect(status().isNotFound)

        send(delete("/api/sessions/$id"), alice).andExpect(status().isNoContent)
        send(get("/api/sessions/$id"), alice).andExpect(status().isNotFound)
    }

    @Test
    fun `start rejects a replaced exercise even when the variant ID stays the same`() {
        val slot = legsA.exercises[0]
        val alternate = ProgramExercise(parent = slot, exercise = bench, position = 1)
        slot.alternates += alternate
        em.persist(alternate)
        em.flush()

        legsA.program.active = true
        send(get("/api/overview"), alice)
            .andExpect(jsonPath("$.activeProgram.workouts[0].variantSlots[0].variants[1].exerciseId").value(bench.id))

        val request = mapOf(
            "programWorkoutId" to legsA.id,
            "variantSelections" to mapOf(slot.id!! to mapOf("variantId" to alternate.id, "exerciseId" to bench.id))
        )
        alternate.exercise = Exercise(name = "Leg Press").also { em.persist(it) }
        em.flush()
        em.clear()

        send(post("/api/sessions"), alice, request)
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors.variantSelections").exists())
        send(get("/api/sessions"), alice).andExpect(jsonPath("$.length()").value(0))
    }

    @Test
    fun `start rotates the alternates of a slot and shows the last time of the chosen exercise`() {
        val slot = legsA.exercises[0]
        val alternate = ProgramExercise(parent = slot, exercise = bench, position = 1)
        alternate.sets += ProgramSet(programExercise = alternate, position = 0, targetReps = 10)
        slot.alternates += alternate
        em.persist(alternate)
        // Bench press two weeks ago, in another workout
        history(alice, "Push", daysAgo = 14, finished = true, exercise = bench, sets = listOf(Triple(10, "60", true)))
        em.flush()
        em.clear()

        send(post("/api/sessions"), alice, mapOf(
            "programWorkoutId" to legsA.id,
            "variantSelections" to mapOf(slot.id!! to mapOf("variantId" to alternate.id, "exerciseId" to bench.id))
        ))
            .andExpect(status().isCreated)
            .andExpect(jsonPath("$.exercises[0].exerciseName").value("Bench Press"))
            .andExpect(jsonPath("$.exercises[0].variant").value(1))
            .andExpect(jsonPath("$.exercises[0].sets[0].targetReps").value(10))

        send(post("/api/sessions"), alice, mapOf(
            "programWorkoutId" to legsA.id,
            "variantSelections" to mapOf(slot.id!! to mapOf("variantId" to -1L, "exerciseId" to bench.id))
        )).andExpect(status().isBadRequest)

        // No earlier session of Legs A: variant A
        val first = send(post("/api/sessions"), alice, mapOf("programWorkoutId" to legsA.id))
            .andExpect(status().isCreated)
            .andExpect(jsonPath("$.exercises[0].exerciseName").value("Squat"))
            .andExpect(jsonPath("$.exercises[0].variant").value(0))
        val firstId = tree(first).at("/id").asLong()
        send(post("/api/sessions/$firstId/finish"), alice).andExpect(status().isOk)
        em.flush()
        em.clear()

        // The last Legs A session had A: variant B, with its own sets and its own last time
        val second = send(post("/api/sessions"), alice, mapOf("programWorkoutId" to legsA.id))
            .andExpect(status().isCreated)
            .andExpect(jsonPath("$.exercises[0].exerciseName").value("Bench Press"))
            .andExpect(jsonPath("$.exercises[0].variant").value(1))
            .andExpect(jsonPath("$.exercises[0].sets.length()").value(1))
            .andExpect(jsonPath("$.exercises[0].sets[0].targetReps").value(10))
            .andExpect(jsonPath("$.exercises[0].previous.sets[0].kg").value(60))
        val secondId = tree(second).at("/id").asLong()
        send(post("/api/sessions/$secondId/finish"), alice).andExpect(status().isOk)
        em.flush()
        em.clear()

        // Back to A
        send(post("/api/sessions"), alice, mapOf("programWorkoutId" to legsA.id))
            .andExpect(jsonPath("$.exercises[0].exerciseName").value("Squat"))
            .andExpect(jsonPath("$.exercises[0].variant").value(0))
    }

    @Test
    fun `automatic rotation uses the selected slot even when a different slot has the same exercise`() {
        val slot = legsA.exercises.first()
        val alternate = ProgramExercise(parent = slot, exercise = bench, position = 1)
        slot.alternates += alternate
        em.persist(alternate)
        legsA.exercises += ProgramExercise(workout = legsA, exercise = bench, position = 1)
        em.flush()
        em.clear()
        val request = mapOf("programWorkoutId" to legsA.id)
        val first = tree(send(post("/api/sessions"), alice, request))
        val id = first.at("/id").asLong()
        send(post("/api/sessions/$id/finish"), alice).andExpect(status().isOk)
        em.flush()
        em.clear()
        send(post("/api/sessions"), alice, request)
            .andExpect(jsonPath("$.exercises[0].variant").value(1))
    }

    @Test
    fun `variants keep separate results and retain their plan after the program changes`() {
        val slot = legsA.exercises.first()
        slot.restSeconds = 90
        slot.supersetNext = true
        slot.sets[1].dropSet = true
        val alternate = ProgramExercise(parent = slot, exercise = bench, position = 1, restSeconds = 45)
        slot.alternates += alternate
        em.persist(alternate)
        legsA.exercises += ProgramExercise(workout = legsA, exercise = bench, position = 1)
        em.flush()

        val started = tree(send(post("/api/sessions"), alice, mapOf("programWorkoutId" to legsA.id))
            .andExpect(jsonPath("$.exercises[0].sets[1].dropSet").value(true))
            .andExpect(jsonPath("$.exercises[0].supersetNext").value(true))
            .andExpect(jsonPath("$.exercises[1].selected").value(false)))
        val id = started.at("/id").asLong()
        alternate.restSeconds = 30
        em.flush()
        em.clear()

        val exercises = listOf(squat, bench, bench).mapIndexed { i, exercise ->
            mapOf<String, Any?>(
                "id" to started.at("/exercises/$i/id").asLong(), "exerciseId" to exercise.id,
                "selected" to (i != 0), "supersetNext" to (i < 2),
                "sets" to if (i == 2) emptyList() else listOf(
                    mapOf("kg" to (if (i == 0) 37.5 else 0), "reps" to 10 + i, "completed" to true)
                )
            )
        }
        send(put("/api/sessions/$id"), alice, mapOf("name" to "Day", "exercises" to exercises))
            .andExpect(status().isOk)
        send(post("/api/sessions/$id/finish"), alice).andExpect(status().isOk)
        em.flush()
        em.clear()
        send(get("/api/sessions/$id"), alice)
            .andExpect(jsonPath("$.exercises[0].selected").value(false))
            .andExpect(jsonPath("$.exercises[0].sets[0].kg").value(37.5))
            .andExpect(jsonPath("$.exercises[1].selected").value(true))
            .andExpect(jsonPath("$.exercises[1].sets[0].kg").value(0))
            .andExpect(jsonPath("$.exercises[1].restSeconds").value(45))
        send(get("/api/sessions"), alice)
            .andExpect(jsonPath("$[0].completedSetCount").value(2))
            .andExpect(jsonPath("$[0].exerciseCount").value(3))
    }

    @Test
    fun `finish copies only requested additions once and leaves logged weights in history`() {
        val programId = legsA.program.id
        val started = tree(send(post("/api/sessions"), alice, mapOf("programWorkoutId" to legsA.id)))
        val id = started.at("/id").asLong()
        val additions = listOf(bench, squat).map { exercise ->
            mapOf("exerciseId" to exercise.id, "restSeconds" to 45, "sets" to listOf(
                mapOf("kg" to 15, "reps" to 8, "completed" to true),
                mapOf("kg" to 10, "reps" to 6, "completed" to true, "dropSet" to true)
            ))
        }
        val saved = tree(send(put("/api/sessions/$id"), alice,
            mapOf("name" to "Day", "exercises" to additions)).andExpect(status().isOk))
        val copy = mapOf("addToProgram" to listOf(saved.at("/exercises/0/id").asLong()))
        repeat(2) {
            send(post("/api/sessions/$id/finish"), alice, copy).andExpect(status().isOk)
            em.flush()
            em.clear()
        }
        send(get("/api/programs/$programId"), alice)
            .andExpect(jsonPath("$.workouts[0].exercises.length()").value(2))
            .andExpect(jsonPath("$.workouts[0].exercises[1].exerciseId").value(bench.id))
            .andExpect(jsonPath("$.workouts[0].exercises[1].restSeconds").value(45))
            .andExpect(jsonPath("$.workouts[0].exercises[1].sets[1].dropSet").value(true))
            .andExpect(jsonPath("$.workouts[0].exercises[1].sets[1].targetKg").isEmpty())
    }

    @Test
    fun `cannot append an existing program exercise as a new addition`() {
        val started = tree(send(post("/api/sessions"), alice, mapOf("programWorkoutId" to legsA.id)))
        val id = started.at("/id").asLong()
        send(post("/api/sessions/$id/finish"), alice,
            mapOf("addToProgram" to listOf(started.at("/exercises/0/id").asLong())))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors.addToProgram").exists())
    }
}
