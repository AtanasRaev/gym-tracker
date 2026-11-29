package com.gymtracker.backend.web

import com.gymtracker.backend.database.model.Exercise
import jakarta.persistence.EntityManager
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.transaction.annotation.Transactional
import java.util.UUID

/** Runs against the PostgreSQL database in DB_URL. Each test is rolled back. */
@SpringBootTest(properties = ["exercise-import.on-startup=false"])
@AutoConfigureMockMvc
@Transactional
class ExerciseSearchApiTest {

    @Autowired
    lateinit var mvc: MockMvc

    @Autowired
    lateinit var em: EntityManager

    @Test
    fun `finds exercises by part of the name, whatever the letter case`() {
        // A random prefix, so that the catalog rows in the dev database do not match
        val tag = "zq" + UUID.randomUUID().toString().take(8)
        em.persist(Exercise(name = "$tag Leg Press"))
        em.persist(Exercise(name = "$tag Bench Press"))
        em.persist(Exercise(name = "$tag Squat"))
        em.flush()

        mvc.perform(get("/api/exercises").param("q", tag))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.page.totalElements").value(3))

        mvc.perform(get("/api/exercises").param("q", "  ${tag.uppercase()} BENCH "))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.page.totalElements").value(1))
            .andExpect(jsonPath("$.content[0].name").value("$tag Bench Press"))
    }
}
