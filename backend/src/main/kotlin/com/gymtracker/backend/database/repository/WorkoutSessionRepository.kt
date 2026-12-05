package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.WorkoutSession
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
interface WorkoutSessionRepository : JpaRepository<WorkoutSession, Long> {
    fun findAllByUserIdOrderByStartedAtDesc(userId: UUID): List<WorkoutSession>

    fun findByIdAndUserId(id: Long, userId: UUID): WorkoutSession?

    /** The newest sessions. [pageable] sets how many. */
    fun findByUserIdOrderByStartedAtDesc(userId: UUID, pageable: Pageable): List<WorkoutSession>

    /** The newest session that is not finished. */
    fun findFirstByUserIdAndFinishedAtIsNullOrderByStartedAtDesc(userId: UUID): WorkoutSession?

    /**
     * For each day of the program: the day id and the start time of its newest finished session,
     * as `[Long, Instant]`. A day without a finished session is not in the result.
     */
    @Query(
        """
        SELECT s.programWorkout.id, MAX(s.startedAt) FROM WorkoutSession s
        WHERE s.user.id = :userId AND s.programWorkout.program.id = :programId AND s.finishedAt IS NOT NULL
        GROUP BY s.programWorkout.id
        """
    )
    fun findLastFinishedByWorkout(userId: UUID, programId: Long): List<Array<Any>>

    /** The last finished session of a program workout. */
    fun findFirstByUserIdAndProgramWorkoutIdAndFinishedAtIsNotNullOrderByStartedAtDesc(
        userId: UUID,
        programWorkoutId: Long
    ): WorkoutSession?
}
