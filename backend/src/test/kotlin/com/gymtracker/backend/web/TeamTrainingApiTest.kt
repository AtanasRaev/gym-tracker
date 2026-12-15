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
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.transaction.annotation.Transactional
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.util.UUID
import kotlin.test.assertNotEquals

@SpringBootTest(properties = ["exercise-import.on-startup=false"])
@AutoConfigureMockMvc
@Transactional
class TeamTrainingApiTest {
    @Autowired lateinit var mvc: MockMvc
    @Autowired lateinit var em: EntityManager
    @Autowired lateinit var json: JsonMapper

    lateinit var alice: UserEntity
    lateinit var bob: UserEntity
    lateinit var chris: UserEntity
    lateinit var outsider: UserEntity
    lateinit var library: String
    var squat = 0L
    var custom = 0L

    @BeforeEach
    fun setUp() {
        alice = newUser()
        bob = newUser()
        chris = newUser()
        outsider = newUser()
        squat = Exercise(name = "Team Squat").also(em::persist).id!!
        custom = Exercise(name = "Custom Press", instructions = "Use the lower handles.", owner = alice).also(em::persist).id!!
        em.flush()
        val team = send(post("/api/teams"), alice, mapOf("name" to "Test gym")).andExpect(status().isCreated).body()
        library = "/api/teams/${team.path("id").asString()}/training"
        listOf(bob, chris).forEach {
            send(post("/api/teams/join"), it, mapOf("inviteCode" to team.path("inviteCode").asString()))
                .andExpect(status().isOk)
        }
    }

    @Test
    fun `copies shared plans with settings and applies only the proposed fields to the selected account`() {
        val set = mapOf("targetReps" to 10, "targetKg" to 100)
        val program = send(post("/api/programs"), alice, mapOf(
            "name" to "Strength", "description" to "Gym plan",
            "workouts" to listOf(mapOf("name" to "Legs", "exercises" to listOf(
                mapOf("exerciseId" to squat, "restSeconds" to 90, "sets" to listOf(set),
                    "alternates" to listOf(mapOf("exerciseId" to custom, "sets" to listOf(set))))
            )))
        )).andExpect(status().isCreated).body()
        val sourceId = program.path("id").asLong()
        setMachine(alice, squat, 4)
        setMachine(bob, squat, 2)
        val shared = share(mapOf("kind" to "PROGRAM", "sourceId" to sourceId))
        val sharedPath = "$library/${shared.path("id").asString()}"
        send(get(sharedPath), outsider).andExpect(status().isNotFound)
        send(post("$sharedPath/copy"), outsider, emptyMap<String, Any>()).andExpect(status().isNotFound)
        send(get(sharedPath), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$.content.exercises['$squat'].settings[0].value").value(4))
        val bobCopy = copyProgram(sharedPath, bob)
        val chrisCopy = copyProgram(sharedPath, chris)
        val bobPath = "/api/programs/$bobCopy"
        val bobProgram = send(get(bobPath), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$.workouts[0].exercises[0].settings[0].value").value(2))
            .andExpect(jsonPath("$.workouts[0].exercises[0].alternates[0].exerciseName").value("Custom Press")).body()
        val cloned = bobProgram.at("/workouts/0/exercises/0/alternates/0/exerciseId").asLong()
        assertNotEquals(custom, cloned)
        send(get("/api/exercises").param("q", "Custom Press"), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$.content[0].id").value(cloned))
            .andExpect(jsonPath("$.content[0].instructions").value("Use the lower handles."))
        send(get("/api/exercises/$cloned/settings"), chris).andExpect(status().isNotFound)

        fun changeWeight(kg: Int) {
            val edited = json.readTree(send(get(bobPath), bob).andReturn().response.contentAsString)
            (edited as tools.jackson.databind.node.ObjectNode).put("description", "Personal notes")
            (edited.at("/workouts/0/exercises/0/sets/0") as tools.jackson.databind.node.ObjectNode).put("targetKg", kg)
            send(put(bobPath), bob, edited).andExpect(status().isOk)
        }

        changeWeight(75)
        val workout = program.at("/workouts/0")
        val exercise = workout.at("/exercises/0")
        val suggestion = send(post("$sharedPath/suggestions"), chris, mapOf(
            "change" to mapOf("field" to "SET", "workoutId" to workout.path("id").asLong(),
                "exerciseEntryId" to exercise.path("id").asLong(), "setId" to exercise.at("/sets/0/id").asLong(),
                "set" to mapOf("reps" to 12, "kg" to 100)
            ),
            "reason" to "Try two more reps."
        )).andExpect(status().isCreated).body()
        val suggestionPath = "$sharedPath/suggestions/${suggestion.path("id").asString()}"
        send(get("$sharedPath/suggestions"), outsider).andExpect(status().isNotFound)
        send(get("$sharedPath/suggestions"), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$[0].reason").value("Try two more reps."))
        val stale = send(get("$suggestionPath/review"), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$.before").value("10 reps · 75 kg"))
            .andExpect(jsonPath("$.after").value("12 reps · 75 kg")).body().path("token").asString()
        changeWeight(70)
        send(post("$suggestionPath/apply"), bob, mapOf("token" to stale)).andExpect(status().isConflict)
        val review = send(get("$suggestionPath/review"), bob).andExpect(status().isOk).body().path("token").asString()
        repeat(2) {
            send(post("$suggestionPath/apply"), bob, mapOf("token" to review)).andExpect(status().isNoContent)
        }
        send(get(bobPath), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$.description").value("Personal notes"))
            .andExpect(jsonPath("$.workouts[0].exercises[0].sets[0].targetReps").value(12))
            .andExpect(jsonPath("$.workouts[0].exercises[0].sets[0].targetKg").value(70))
        send(get("/api/programs/$chrisCopy"), chris).andExpect(status().isOk)
            .andExpect(jsonPath("$.workouts[0].exercises[0].sets[0].targetReps").value(10))
        send(get("/api/programs/$sourceId"), alice).andExpect(status().isOk)
            .andExpect(jsonPath("$.workouts[0].exercises[0].sets[0].targetReps").value(10))
        send(get(sharedPath), chris).andExpect(status().isOk)
            .andExpect(jsonPath("$.content.workouts[0].exercises[0].sets[0].targetReps").value(10))
        val authorReview = send(get("$suggestionPath/review"), alice).andExpect(status().isOk)
            .andExpect(jsonPath("$.copy.programId").value(sourceId)).body().path("token").asString()
        send(post("$suggestionPath/apply"), alice, mapOf("token" to authorReview)).andExpect(status().isNoContent)
        send(get("/api/programs/$sourceId"), alice).andExpect(status().isOk)
            .andExpect(jsonPath("$.workouts[0].exercises[0].sets[0].targetReps").value(12))
        send(get(sharedPath), chris).andExpect(status().isOk)
            .andExpect(jsonPath("$.content.workouts[0].exercises[0].sets[0].targetReps").value(10))
    }

    @Test
    fun `shares a single workout exercise sets and machine settings`() {
        val program = send(post("/api/programs"), alice, mapOf("name" to "Strength", "workouts" to listOf(
            mapOf("name" to "Legs", "exercises" to listOf(mapOf("exerciseId" to squat,
                "sets" to listOf(mapOf("targetReps" to 8), mapOf("dropSet" to true, "targetReps" to 8, "targetKg" to 95))))),
            mapOf("name" to "Press")
        ))).andExpect(status().isCreated).body()
        setMachine(alice, squat, 4)
        setMachine(bob, squat, 9)
        val source = program.path("id").asLong()
        val workout = program.at("/workouts/0/id").asLong()
        val entry = program.at("/workouts/0/exercises/0/id").asLong()
        val workoutShare = share(mapOf("kind" to "WORKOUT", "sourceId" to source, "workoutId" to workout))
        val workoutPath = "$library/${workoutShare.path("id").asString()}"
        val workoutCopy = copyProgram(workoutPath, bob)
        send(get("/api/programs/$workoutCopy"), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$.workouts.length()").value(1)).andExpect(jsonPath("$.workouts[0].name").value("Legs"))
        val rename = send(post("$workoutPath/suggestions"), bob, mapOf(
            "change" to mapOf("field" to "WORKOUT_NAME", "workoutId" to workout, "text" to "Heavy legs")
        )).andExpect(status().isCreated).body()
        val renamePath = "$workoutPath/suggestions/${rename.path("id").asString()}"
        val renameReview = send(get("$renamePath/review"), alice).andExpect(status().isOk).body()
        send(post("$renamePath/apply"), alice, mapOf("token" to renameReview.path("token").asString())).andExpect(status().isNoContent)
        send(get("/api/programs/$source"), alice).andExpect(status().isOk)
            .andExpect(jsonPath("$.name").value("Strength"))
            .andExpect(jsonPath("$.workouts[0].name").value("Heavy legs"))
            .andExpect(jsonPath("$.workouts[1].name").value("Press"))
        send(get("/api/programs/$workoutCopy"), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$.workouts[0].name").value("Legs"))
        val sets = share(mapOf(
            "kind" to "SETS", "sourceId" to source, "workoutId" to workout, "exerciseEntryId" to entry, "includeSettings" to false
        ))
        val setCopy = copyProgram("$library/${sets.path("id").asString()}", chris)
        send(get("/api/programs/$setCopy"), chris).andExpect(status().isOk)
            .andExpect(jsonPath("$.workouts[0].exercises[0].sets[1].dropSet").value(true))
            .andExpect(jsonPath("$.workouts[0].exercises[0].sets[1].targetKg").value(95))
            .andExpect(jsonPath("$.workouts[0].exercises[0].settings.length()").value(0))
        val settings = share(mapOf("kind" to "SETTINGS", "sourceId" to squat))
        val settingsPath = "$library/${settings.path("id").asString()}"
        send(post("$settingsPath/copy"), bob, emptyMap<String, Any>()).andExpect(status().isOk)
        send(get("/api/exercises/$squat/settings"), bob).andExpect(jsonPath("$[0].value").value(4))

        val proposal = send(post("$settingsPath/suggestions"), alice, mapOf(
            "change" to mapOf("field" to "SETTING", "exerciseId" to squat,
                "setting" to mapOf("name" to "Seat", "value" to 7, "unit" to "POSITION"))
        )).andExpect(status().isCreated).body()
        val suggestionPath = "$settingsPath/suggestions/${proposal.path("id").asString()}"
        val token = send(get("$suggestionPath/review"), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$.before").value("4 position")).andReturn().response.contentAsString
        send(post("$suggestionPath/apply"), bob, mapOf("token" to json.readTree(token).path("token").asString()))
            .andExpect(status().isNoContent)
        send(get("/api/exercises/$squat/settings"), bob).andExpect(jsonPath("$[0].value").value(7))
        send(get("/api/exercises/$squat/settings"), alice).andExpect(jsonPath("$[0].value").value(4))
    }

    @Test
    fun `shares a logged workout and copies fresh sets without adding a completed workout to history`() {
        val session = send(post("/api/sessions"), alice, mapOf("name" to "Leg day")).andExpect(status().isCreated).body()
        val sessionId = session.path("id").asLong()
        val source = "/api/sessions/$sessionId"
        val shareRequest = mapOf("kind" to "SESSION", "sourceId" to sessionId)
        send(post(library), alice, shareRequest).andExpect(status().isBadRequest)
        send(put(source), alice, mapOf(
            "name" to "Leg day", "notes" to "Complete",
            "exercises" to listOf(mapOf("exerciseId" to squat, "restSeconds" to 90, "sets" to listOf(
                mapOf("reps" to 5, "kg" to 100, "completed" to true), mapOf("reps" to 3, "kg" to 80, "dropSet" to true)
            )))
        )).andExpect(status().isOk)
        send(post("$source/finish"), alice).andExpect(status().isOk)
        send(post(library), bob, shareRequest).andExpect(status().isNotFound)
        val share = share(shareRequest)
        val path = "$library/${share.path("id").asString()}"
        send(get(path), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$.content.workouts[0].exercises[0].sets[0].completed").value(true))
        val copy = send(post("$path/copy"), bob, emptyMap<String, Any>()).andExpect(status().isOk).body()
        val copyId = copy.path("sessionId").asLong()
        send(get("/api/sessions/$copyId"), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$.finishedAt").doesNotExist())
            .andExpect(jsonPath("$.notes").value("Complete"))
            .andExpect(jsonPath("$.exercises[0].sets[0].completed").value(false))
            .andExpect(jsonPath("$.exercises[0].sets[0].kg").value(100))
            .andExpect(jsonPath("$.exercises[0].sets[1].dropSet").value(true))
        val sharedWorkout = share.at("/content/workouts/0")
        val suggestion = send(post("$path/suggestions"), alice, mapOf(
            "change" to mapOf("field" to "REST", "workoutId" to sharedWorkout.path("id").asLong(),
                "exerciseEntryId" to sharedWorkout.at("/exercises/0/id").asLong(), "restSeconds" to null)
        )).andExpect(status().isCreated).body()
        val reviewPath = "$path/suggestions/${suggestion.path("id").asString()}"
        val review = send(get("$reviewPath/review"), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$.before").value("90 sec")).body()
        send(post("$reviewPath/apply"), bob, mapOf("token" to review.path("token").asString())).andExpect(status().isNoContent)
        send(get("/api/sessions/$copyId"), bob).andExpect(status().isOk)
            .andExpect(jsonPath("$.exercises[0].restSeconds").doesNotExist())
            .andExpect(jsonPath("$.exercises[0].sets[0].kg").value(100))
        send(get(source), alice).andExpect(status().isOk)
            .andExpect(jsonPath("$.exercises[0].restSeconds").value(90))
    }

    private fun setMachine(user: UserEntity, id: Long, value: Int) {
        send(put("/api/exercises/$id/settings"), user,
            mapOf("settings" to listOf(mapOf("name" to "Seat", "value" to value, "unit" to "POSITION"))))
            .andExpect(status().isOk)
    }

    private fun share(input: Any): JsonNode = send(post(library), alice, input).andExpect(status().isCreated).body()

    private fun copyProgram(path: String, user: UserEntity) =
        send(post("$path/copy"), user, mapOf("includeSettings" to true)).andExpect(status().isOk).body().path("programId").asLong()

    private fun ResultActions.body(): JsonNode = json.readTree(andReturn().response.contentAsString)

    private fun send(request: MockHttpServletRequestBuilder, user: UserEntity, body: Any? = null): ResultActions {
        request.with(user(user.email).roles("USER")).with(csrf())
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body))
        return mvc.perform(request)
    }

    private fun newUser(): UserEntity {
        val tag = UUID.randomUUID().toString()
        return UserEntity(email = "$tag@test.local", password = "x", username = tag).also(em::persist)
    }
}
