package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.WorkoutSession
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
interface WorkoutSessionRepository : JpaRepository<WorkoutSession, Long> {
    fun findAllByUserIdOrderByStartedAtDesc(userId: UUID): List<WorkoutSession>

    fun findByIdAndUserId(id: Long, userId: UUID): WorkoutSession?

    /** The last finished session of a program workout. */
    fun findFirstByUserIdAndProgramWorkoutIdAndFinishedAtIsNotNullOrderByStartedAtDesc(
        userId: UUID,
        programWorkoutId: Long
    ): WorkoutSession?
}
