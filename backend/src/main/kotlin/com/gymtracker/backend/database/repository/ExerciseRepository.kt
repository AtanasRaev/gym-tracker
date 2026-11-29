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
     * Finds the exercises whose name contains [namePattern], that have [primaryMuscle] as a primary
     * muscle, and that have [secondaryMuscle] as a secondary muscle. An empty value does not filter. [namePattern] must be lowercase, with `%`, `_` and `\` escaped.
     */
    @Query(
        """
        SELECT e FROM Exercise e
        WHERE (:namePattern = '' OR lower(e.name) LIKE concat('%', :namePattern, '%') ESCAPE '\')
          AND (:primaryMuscle = '' OR EXISTS (
                SELECT m FROM e.primaryMuscles m WHERE lower(m.name) = lower(:primaryMuscle)))
          AND (:secondaryMuscle = '' OR EXISTS (
                SELECT m FROM e.secondaryMuscles m WHERE lower(m.name) = lower(:secondaryMuscle)))
        """
    )
    fun search(namePattern: String, primaryMuscle: String, secondaryMuscle: String, pageable: Pageable): Page<Exercise>
}
