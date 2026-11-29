package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.SessionExercise
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository
import java.time.Instant
import java.util.UUID

@Repository
interface SessionExerciseRepository : JpaRepository<SessionExercise, Long> {
    /**
     * For each exercise, the ID of the last time the user did it: the session exercise from the
     * latest finished session that started before [before] and has at least one completed set.
     * When a session has the exercise more than once, the first one counts.
     */
    @Query(
        nativeQuery = true,
        value = """
            SELECT DISTINCT ON (se.exercise_id) se.id
            FROM session_exercises se
            JOIN workout_sessions s ON s.id = se.session_id
            WHERE s.user_id = :userId
              AND s.finished_at IS NOT NULL
              AND s.started_at < :before
              AND se.exercise_id IN (:exerciseIds)
              AND EXISTS (
                  SELECT 1 FROM session_sets ss
                  WHERE ss.session_exercise_id = se.id AND ss.completed_at IS NOT NULL
              )
            ORDER BY se.exercise_id, s.started_at DESC, se.position
        """
    )
    fun findLatestIdsBefore(userId: UUID, exerciseIds: Collection<Long>, before: Instant): List<Long>
}
