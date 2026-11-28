package com.gymtracker.backend.database

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.ProgramExercise
import com.gymtracker.backend.database.model.ProgramSet
import com.gymtracker.backend.database.model.ProgramWorkout
import com.gymtracker.backend.database.model.SessionExercise
import com.gymtracker.backend.database.model.SessionSet
import com.gymtracker.backend.database.model.TrainingProgram
import com.gymtracker.backend.database.model.UserEntity
import com.gymtracker.backend.database.model.WorkoutSession
import jakarta.persistence.EntityManager
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase
import java.math.BigDecimal
import java.time.Instant
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull

/**
 * Runs against the PostgreSQL database in DB_URL, with the Flyway migrations.
 * Each test runs in a transaction that is rolled back.
 */
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class TrainingSchemaTest {

    @Autowired
    lateinit var em: EntityManager

    private fun newUser(): UserEntity {
        val tag = UUID.randomUUID().toString()
        return UserEntity(email = "$tag@test.local", password = "x", username = tag).also { em.persist(it) }
    }

    private fun newExercise(name: String) = Exercise(name = name).also { em.persist(it) }

    /** Checks the deferred constraints now instead of at commit, then defers them again. */
    private fun checkDeferredConstraints() {
        em.flush()
        em.createNativeQuery("SET CONSTRAINTS ALL IMMEDIATE").executeUpdate()
        em.createNativeQuery("SET CONSTRAINTS ALL DEFERRED").executeUpdate()
    }

    private fun programWithTwoWorkouts(user: UserEntity, bench: Exercise): TrainingProgram {
        val program = TrainingProgram(user = user, name = "PPL")
        val pull = ProgramWorkout(program = program, name = "Pull", position = 1)
        val push = ProgramWorkout(program = program, name = "Push", position = 0)
        // Add in the wrong order: the load must sort by position.
        program.workouts.addAll(listOf(pull, push))
        val benchPress = ProgramExercise(workout = push, exercise = bench, position = 0, restSeconds = 120)
        benchPress.sets.add(ProgramSet(programExercise = benchPress, position = 1, targetReps = 5, targetKg = BigDecimal("62.50")))
        benchPress.sets.add(ProgramSet(programExercise = benchPress, position = 0, targetReps = 8))
        push.exercises.add(benchPress)
        em.persist(program)
        checkDeferredConstraints()
        return program
    }

    @Test
    fun `saves a program tree and loads it in position order`() {
        val user = newUser()
        val program = programWithTwoWorkouts(user, newExercise("Bench Press"))
        em.clear()

        val loaded = em.find(TrainingProgram::class.java, program.id)
        assertEquals(listOf("Push", "Pull"), loaded.workouts.map { it.name })
        val sets = loaded.workouts[0].exercises.single().sets
        assertEquals(listOf(8, 5), sets.map { it.targetReps })
        assertNull(sets[0].targetKg)
        assertEquals(0, BigDecimal("62.5").compareTo(sets[1].targetKg))
        assertNotNull(loaded.createdAt)
        assertEquals(user.id, loaded.user.id)
    }

    @Test
    fun `swaps two workout positions in one transaction`() {
        val program = programWithTwoWorkouts(newUser(), newExercise("Bench Press"))
        program.workouts.forEach { it.position = 1 - it.position }
        checkDeferredConstraints()
        em.clear()

        val loaded = em.find(TrainingProgram::class.java, program.id)
        assertEquals(listOf("Pull", "Push"), loaded.workouts.map { it.name })
    }

    @Test
    fun `rejects two workouts at the same position`() {
        val program = programWithTwoWorkouts(newUser(), newExercise("Bench Press"))
        program.workouts.forEach { it.position = 0 }
        assertFailsWith<Exception> { checkDeferredConstraints() }
    }

    @Test
    fun `keeps the session history when the program is deleted`() {
        val user = newUser()
        val bench = newExercise("Bench Press")
        val program = programWithTwoWorkouts(user, bench)
        val push = program.workouts.first { it.name == "Push" }

        val session = WorkoutSession(user = user, programWorkout = push, name = push.name)
        val logged = SessionExercise(session = session, exercise = bench, position = 0)
        logged.sets.add(
            SessionSet(sessionExercise = logged, position = 0, reps = 8, kg = BigDecimal("60"), completedAt = Instant.now())
        )
        logged.sets.add(SessionSet(sessionExercise = logged, position = 1))
        session.exercises.add(logged)
        em.persist(session)
        checkDeferredConstraints()
        em.clear()

        // Like a delete request: only the program is loaded. PostgreSQL sets
        // workout_sessions.program_workout_id to NULL.
        em.remove(em.find(TrainingProgram::class.java, program.id))
        em.flush()
        em.clear()

        val loaded = em.find(WorkoutSession::class.java, session.id)
        assertNull(loaded.programWorkout)
        assertEquals("Push", loaded.name)
        val sets = loaded.exercises.single().sets
        assertEquals(listOf(8, null), sets.map { it.reps })
        assertEquals("Bench Press", loaded.exercises.single().exercise.name)
    }

    @Test
    fun `rejects a completed set without reps and kg`() {
        val user = newUser()
        val session = WorkoutSession(user = user, name = "Ad hoc")
        val logged = SessionExercise(session = session, exercise = newExercise("Squat"), position = 0)
        logged.sets.add(SessionSet(sessionExercise = logged, position = 0, completedAt = Instant.now()))
        session.exercises.add(logged)
        // IDENTITY ids make Hibernate insert during persist.
        assertFailsWith<Exception> {
            em.persist(session)
            em.flush()
        }
    }
}
