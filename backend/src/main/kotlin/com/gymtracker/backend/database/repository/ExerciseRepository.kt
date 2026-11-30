package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.Exercise
import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository
import java.util.UUID

/**
 * A user can see the catalog exercises (no owner) and their own custom exercises.
 * A null [userId] (a visitor who is not logged in) sees only the catalog.
 */
@Repository
interface ExerciseRepository : JpaRepository<Exercise, Long> {
    fun findByExternalSourceAndExternalId(externalSource: String, externalId: String): Exercise?
    fun existsByExternalSource(externalSource: String): Boolean

    /**
     * Finds the exercises that [userId] can see, whose name contains [namePattern], that have
     * [primaryMuscle] as a primary muscle, and that have [secondaryMuscle] as a secondary muscle.
     * An empty value does not filter. [namePattern] must be lowercase, with `%`, `_` and `\` escaped.
     * [source] is `CUSTOM` for only the custom exercises of the user, or `CATALOG` for only the catalog.
     * The custom exercises of the user come first. The sort of [pageable] orders the rows in each group.
     */
    @Query(
        """
        SELECT e FROM Exercise e
        WHERE (e.owner IS NULL OR e.owner.id = :userId)
          AND (:namePattern = '' OR lower(e.name) LIKE concat('%', :namePattern, '%') ESCAPE '\')
          AND (:primaryMuscle = '' OR EXISTS (
                SELECT m FROM e.primaryMuscles m WHERE lower(m.name) = lower(:primaryMuscle)))
          AND (:secondaryMuscle = '' OR EXISTS (
                SELECT m FROM e.secondaryMuscles m WHERE lower(m.name) = lower(:secondaryMuscle)))
          AND (:source = ''
                OR (:source = 'CUSTOM' AND e.owner IS NOT NULL)
                OR (:source = 'CATALOG' AND e.owner IS NULL))
        ORDER BY CASE WHEN e.owner IS NULL THEN 1 ELSE 0 END
        """
    )
    fun search(
        userId: UUID?,
        namePattern: String,
        primaryMuscle: String,
        secondaryMuscle: String,
        source: String,
        pageable: Pageable
    ): Page<Exercise>

    /** The exercises in [ids] that [userId] can see. The other IDs are not in the result. */
    @Query("SELECT e FROM Exercise e WHERE e.id IN :ids AND (e.owner IS NULL OR e.owner.id = :userId)")
    fun findAllVisible(ids: Collection<Long>, userId: UUID): List<Exercise>

    @Query("SELECT e FROM Exercise e WHERE e.id = :id AND (e.owner IS NULL OR e.owner.id = :userId)")
    fun findVisible(id: Long, userId: UUID): Exercise?

    fun findByIdAndOwnerId(id: Long, ownerId: UUID): Exercise?

    /** True when a program or a logged session uses the exercise. */
    @Query(
        """
        SELECT (EXISTS (SELECT 1 FROM ProgramExercise pe WHERE pe.exercise.id = :id)
             OR EXISTS (SELECT 1 FROM SessionExercise se WHERE se.exercise.id = :id))
        """
    )
    fun isUsed(id: Long): Boolean
}
