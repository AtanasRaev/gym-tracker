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
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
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
class ExerciseSettingApiTest {

    @Autowired
    lateinit var mvc: MockMvc

    @Autowired
    lateinit var em: EntityManager

    @Autowired
    lateinit var json: JsonMapper

    lateinit var alice: UserEntity
    lateinit var bob: UserEntity
    var legPress: Long = 0

    @BeforeEach
    fun setUp() {
        alice = newUser()
        bob = newUser()
        legPress = Exercise(name = "Leg Press").also { em.persist(it) }.id!!
        em.flush()
    }

    private fun newUser(): UserEntity {
        val tag = UUID.randomUUID().toString()
        return UserEntity(email = "$tag@test.local", password = "x", username = tag).also { em.persist(it) }
    }

    private fun putSettings(as_: UserEntity, exerciseId: Long, settings: List<Map<String, Any>>) =
        mvc.perform(
            put("/api/exercises/$exerciseId/settings")
                .with(user(as_.email).roles("USER")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(mapOf("settings" to settings)))
        )

    private fun getSettings(as_: UserEntity, exerciseId: Long) =
        mvc.perform(get("/api/exercises/$exerciseId/settings").with(user(as_.email).roles("USER")))

    @Test
    fun `saves, replaces and reads the settings of each user`() {
        putSettings(
            alice, legPress,
            listOf(mapOf("name" to "Seat", "value" to 5, "unit" to "POSITION"), mapOf("name" to "Backrest", "value" to 30, "unit" to "DEGREES"))
        )
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[1].unit").value("DEGREES"))

        // Keep "Seat" with a new value and drop "Backrest": the delete must run before the insert
        putSettings(alice, legPress, listOf(mapOf("name" to "Seat", "value" to 6, "unit" to "POSITION")))
            .andExpect(status().isOk)

        getSettings(alice, legPress)
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].name").value("Seat"))
            .andExpect(jsonPath("$[0].value").value(6))

        getSettings(bob, legPress).andExpect(jsonPath("$.length()").value(0))
    }

    @Test
    fun `rejects duplicate names and bad values`() {
        putSettings(
            alice, legPress,
            listOf(mapOf("name" to "Seat", "value" to 5, "unit" to "POSITION"), mapOf("name" to " seat ", "value" to 6, "unit" to "POSITION"))
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors['settings[1].name']").exists())

        putSettings(alice, legPress, listOf(mapOf("name" to "Seat", "value" to 5.25, "unit" to "POSITION")))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors['settings[0].value']").exists())
    }

    @Test
    fun `gives 404 for an unknown exercise and 401 without a login`() {
        getSettings(alice, -1).andExpect(status().isNotFound)
        mvc.perform(get("/api/exercises/$legPress/settings")).andExpect(status().isUnauthorized)
    }
}
