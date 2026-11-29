package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.MuscleGroup
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository

@Repository
interface MuscleGroupRepository : JpaRepository<MuscleGroup, Long> {
    fun findFirstByNameIgnoreCase(name: String): MuscleGroup?

    @Query("SELECT DISTINCT m.name FROM Exercise e JOIN e.primaryMuscles m ORDER BY m.name")
    fun findPrimaryMuscleNames(): List<String>
}