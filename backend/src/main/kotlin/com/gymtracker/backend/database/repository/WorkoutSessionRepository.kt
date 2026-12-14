package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.WorkoutSession
import com.gymtracker.backend.web.dto.session.SessionSummaryDto
import jakarta.persistence.LockModeType
import org.springframework.data.jpa.repository.Lock
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
interface WorkoutSessionRepository : JpaRepository<WorkoutSession, Long> {
    fun findByIdAndUserId(id: Long, userId: UUID): WorkoutSession?

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from WorkoutSession s where s.id = :id and s.user.id = :userId")
    fun lockOwned(id: Long, userId: UUID): WorkoutSession?

    /** Count sets in the database. Do not load every exercise and set into memory. */
    @Query("""
        SELECT new com.gymtracker.backend.web.dto.session.SessionSummaryDto(
            s.id, s.name, s.programWorkout.id, s.startedAt, s.finishedAt,
            cast((select count(e.id) from SessionExercise e
                where e.session = s and (e.selected = true or exists (
                    select 1 from SessionSet t where t.sessionExercise = e
                    and (t.kg is not null or t.reps is not null)))) as integer),
            cast((select count(t.id) from SessionSet t
                where t.sessionExercise.session = s and t.completedAt is not null) as integer))
        FROM WorkoutSession s
        WHERE s.user.id = :userId AND (:openOnly = false OR s.finishedAt IS NULL)
        ORDER BY s.startedAt DESC, s.id DESC
    """)
    fun summaries(userId: UUID, openOnly: Boolean, pageable: Pageable): List<SessionSummaryDto>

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
