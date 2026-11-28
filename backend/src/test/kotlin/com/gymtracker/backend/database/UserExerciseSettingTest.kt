package com.gymtracker.backend.database

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.UserEntity
import com.gymtracker.backend.database.model.UserExerciseSetting
import com.gymtracker.backend.database.model.enums.SettingUnit
import com.gymtracker.backend.database.repository.UserExerciseSettingRepository
import jakarta.persistence.EntityManager
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase
import java.math.BigDecimal
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/** Runs against the PostgreSQL database in DB_URL. Each test is rolled back. */
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class UserExerciseSettingTest {

    @Autowired
    lateinit var em: EntityManager

    @Autowired
    lateinit var settings: UserExerciseSettingRepository

    private fun newUser(): UserEntity {
        val tag = UUID.randomUUID().toString()
        return UserEntity(email = "$tag@test.local", password = "x", username = tag).also { em.persist(it) }
    }

    private fun setting(user: UserEntity, exercise: Exercise, name: String, value: String, unit: SettingUnit, position: Int) =
        UserExerciseSetting(
            user = user, exercise = exercise, name = name, value = BigDecimal(value), unit = unit, position = position
        )

    @Test
    fun `each user chooses the unit for the same exercise`() {
        val legPress = Exercise(name = "Leg Press").also { em.persist(it) }
        val alice = newUser()
        val bob = newUser()
        // Saved in reverse order: the load must sort by position.
        em.persist(setting(alice, legPress, "Backrest", "30", SettingUnit.DEGREES, 1))
        em.persist(setting(alice, legPress, "Seat", "5", SettingUnit.POSITION, 0))
        em.persist(setting(bob, legPress, "Backrest", "4", SettingUnit.POSITION, 0))
        em.flush()
        em.clear()

        val forAlice = settings.findAllByUserIdAndExerciseIdOrderByPosition(alice.id, legPress.id!!)
        assertEquals(listOf("Seat", "Backrest"), forAlice.map { it.name })
        assertEquals(listOf(SettingUnit.POSITION, SettingUnit.DEGREES), forAlice.map { it.unit })

        val forBob = settings.findAllByUserIdAndExerciseIdInOrderByPosition(bob.id, listOf(legPress.id!!))
        assertEquals(SettingUnit.POSITION, forBob.single().unit)
        assertEquals(0, BigDecimal("4").compareTo(forBob.single().value))
    }

    @Test
    fun `rejects the same setting name twice, whatever the letter case`() {
        val legPress = Exercise(name = "Leg Press").also { em.persist(it) }
        val user = newUser()
        em.persist(setting(user, legPress, "Seat", "5", SettingUnit.POSITION, 0))
        // IDENTITY ids make Hibernate insert during persist.
        assertFailsWith<Exception> {
            em.persist(setting(user, legPress, "seat", "6", SettingUnit.POSITION, 1))
            em.flush()
        }
    }
}
