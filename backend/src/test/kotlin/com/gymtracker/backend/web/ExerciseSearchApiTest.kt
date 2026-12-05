package com.gymtracker.backend.web

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.MuscleGroup
import com.gymtracker.backend.database.model.enums.ExerciseEquipment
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

    @Test
    fun `filters by primary and secondary muscle and treats wildcards in the name as text`() {
        val tag = "zq" + UUID.randomUUID().toString().take(8)
        val chest = MuscleGroup(name = "$tag chest").also { em.persist(it) }
        val triceps = MuscleGroup(name = "$tag triceps").also { em.persist(it) }
        em.persist(Exercise(name = "$tag Bench Press", primaryMuscles = mutableSetOf(chest)))
        em.persist(Exercise(name = "$tag Close-Grip Bench", primaryMuscles = mutableSetOf(triceps),
            secondaryMuscles = mutableSetOf(chest)))
        em.persist(Exercise(name = "$tag 100% Push-up", primaryMuscles = mutableSetOf(chest)))
        em.flush()

        // The primary filter ignores secondary muscles, and letter case does not matter
        mvc.perform(get("/api/exercises").param("q", tag).param("primaryMuscle", "$tag CHEST"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.page.totalElements").value(2))

        mvc.perform(get("/api/exercises").param("q", tag).param("secondaryMuscle", "$tag chest"))
            .andExpect(jsonPath("$.page.totalElements").value(1))
            .andExpect(jsonPath("$.content[0].name").value("$tag Close-Grip Bench"))

        // Both filters must match
        mvc.perform(
            get("/api/exercises").param("q", tag)
                .param("primaryMuscle", "$tag triceps").param("secondaryMuscle", "$tag chest")
        )
            .andExpect(jsonPath("$.page.totalElements").value(1))
        mvc.perform(
            get("/api/exercises").param("q", tag)
                .param("primaryMuscle", "$tag chest").param("secondaryMuscle", "$tag chest")
        )
            .andExpect(jsonPath("$.page.totalElements").value(0))

        mvc.perform(get("/api/exercises").param("q", "$tag bench").param("primaryMuscle", "$tag chest"))
            .andExpect(jsonPath("$.page.totalElements").value(1))
            .andExpect(jsonPath("$.content[0].name").value("$tag Bench Press"))

        // "%" and "_" are not wildcards
        mvc.perform(get("/api/exercises").param("q", "$tag 100%"))
            .andExpect(jsonPath("$.page.totalElements").value(1))
        mvc.perform(get("/api/exercises").param("q", "${tag}_"))
            .andExpect(jsonPath("$.page.totalElements").value(0))

        mvc.perform(get("/api/exercises/muscles"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$[?(@ == '$tag chest')]").exists())
            .andExpect(jsonPath("$[?(@ == '$tag triceps')]").exists())
    }

    @Test
    fun `filters by equipment and lists only the equipment that the other filters leave`() {
        val tag = "zq" + UUID.randomUUID().toString().take(8)
        val chest = MuscleGroup(name = "$tag chest").also { em.persist(it) }
        val quads = MuscleGroup(name = "$tag quads").also { em.persist(it) }
        em.persist(Exercise(name = "$tag Bench Press", equipment = ExerciseEquipment.BARBELL, primaryMuscles = mutableSetOf(chest)))
        em.persist(Exercise(name = "$tag Dumbbell Press", equipment = ExerciseEquipment.DUMBBELL, primaryMuscles = mutableSetOf(chest)))
        em.persist(Exercise(name = "$tag Squat", equipment = ExerciseEquipment.BARBELL, primaryMuscles = mutableSetOf(quads)))
        em.persist(Exercise(name = "$tag Leg Press", equipment = ExerciseEquipment.MACHINE, primaryMuscles = mutableSetOf(quads)))
        em.persist(Exercise(name = "$tag Push-up", primaryMuscles = mutableSetOf(chest)))
        em.flush()

        mvc.perform(get("/api/exercises").param("q", tag).param("equipment", "BARBELL"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.page.totalElements").value(2))
        mvc.perform(get("/api/exercises").param("q", tag).param("primaryMuscle", "$tag chest").param("equipment", "BARBELL"))
            .andExpect(jsonPath("$.page.totalElements").value(1))
            .andExpect(jsonPath("$.content[0].name").value("$tag Bench Press"))
        mvc.perform(get("/api/exercises").param("equipment", "ROCKET"))
            .andExpect(status().isBadRequest)

        // The options: no duplicates, no empty value, in the order of the enum
        mvc.perform(get("/api/exercises/equipment").param("q", tag))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.length()").value(3))
            .andExpect(jsonPath("$[0]").value("MACHINE"))
            .andExpect(jsonPath("$[1]").value("BARBELL"))
            .andExpect(jsonPath("$[2]").value("DUMBBELL"))
        // Only the equipment of the exercises that the muscle filter leaves
        mvc.perform(get("/api/exercises/equipment").param("q", tag).param("primaryMuscle", "$tag chest"))
            .andExpect(jsonPath("$.length()").value(2))
            .andExpect(jsonPath("$[0]").value("BARBELL"))
            .andExpect(jsonPath("$[1]").value("DUMBBELL"))
        mvc.perform(get("/api/exercises/equipment").param("q", "$tag squat"))
            .andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0]").value("BARBELL"))
        mvc.perform(get("/api/exercises/equipment").param("q", tag).param("source", "CUSTOM"))
            .andExpect(jsonPath("$.length()").value(0))
    }
}
