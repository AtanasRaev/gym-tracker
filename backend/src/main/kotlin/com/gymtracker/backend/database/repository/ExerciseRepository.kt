package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.Exercise
import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository

@Repository
interface ExerciseRepository : JpaRepository<Exercise, Long> {
    fun findByExternalSourceAndExternalId(externalSource: String, externalId: String): Exercise?
    fun existsByExternalSource(externalSource: String): Boolean

    /**
     * Finds the exercises whose name contains [namePattern] and that have [muscle] as a primary muscle.
     * An empty value does not filter. [namePattern] must be lowercase, with `%`, `_` and `\` escaped.
     */
    @Query(
        """
        SELECT e FROM Exercise e
        WHERE (:namePattern = '' OR lower(e.name) LIKE concat('%', :namePattern, '%') ESCAPE '\')
          AND (:muscle = '' OR EXISTS (
                SELECT m FROM e.primaryMuscles m WHERE lower(m.name) = lower(:muscle)))
        """
    )
    fun search(namePattern: String, muscle: String, pageable: Pageable): Page<Exercise>
}
