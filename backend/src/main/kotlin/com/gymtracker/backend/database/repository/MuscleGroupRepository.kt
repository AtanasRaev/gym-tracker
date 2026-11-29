package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.MuscleGroup
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository

@Repository
interface MuscleGroupRepository : JpaRepository<MuscleGroup, Long> {
    fun findFirstByNameIgnoreCase(name: String): MuscleGroup?

    /** The names of the muscle groups that at least one exercise uses, as a primary or a secondary muscle. */
    @Query(
        """
        SELECT m.name FROM MuscleGroup m
        WHERE EXISTS (SELECT e FROM Exercise e JOIN e.primaryMuscles p WHERE p = m)
           OR EXISTS (SELECT e FROM Exercise e JOIN e.secondaryMuscles s WHERE s = m)
        ORDER BY m.name
        """
    )
    fun findUsedMuscleNames(): List<String>
}