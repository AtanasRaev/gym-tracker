package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.ProgramWorkout
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
interface ProgramWorkoutRepository : JpaRepository<ProgramWorkout, Long> {
    /** Finds a workout only when its program belongs to the user. */
    fun findByIdAndProgramUserId(id: Long, userId: UUID): ProgramWorkout?
}
